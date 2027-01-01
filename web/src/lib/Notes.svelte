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
  import FullscreenButton from "./ui/FullscreenButton.svelte";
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
    if(!pane.active||pageId<=0||document.hidden)return;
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
    emptyDocument,
    expandGroups,
    exportSVG,
    finishStroke,
    fit,
    hisOwn,
    hit,
    hitTop,
    inkColor,
    isStroke,
    lassoSelection,
    letterOf,
    noteTabSwipe,
    noteTabEdge,
    SQUARE,
    gridStep,
    pagePainter,
    painted,
    paperPattern,
    pointsOf,
    removeElements,
    resizeElement,
    sheetsOf,
    svgPNG,
    strokeColor,
    uid,
    wetBlend,
    world,
    zoomAt,
    type Bounds,
    type CanvasDocument,
    type CanvasElement,
    lightPaper,
    markBox,
    sixDigits,
    type ElementKind,
    type PageItem,
    type Sheet,
    type Point,
    type Viewport,
  } from "./notesCanvas";
  import { onFiles } from "./dragged";
  import { erased, inkOf, struckBy } from "./ink/written";
  import { Rewrites } from "./ink/rewrites";
  import { PenNear, pressOf, pressureOf, samplesOf } from "./ink/press";
  import { along, edgeAt, type Ruler } from "./ink/ruler";
  import RulerEdge from "./ink/Ruler.svelte";
  import ToolMenu from "./ink/ToolMenu.svelte";
  import { Scene, onPixels } from "./ink/scene";
  import { Writing } from "./ink/writing";
  import { Pull } from "./ink/pull";
  import { SETTLES } from "./ink/fresh";
  import { INKS } from "./ink/inks";
  import { straightened } from "./ink/shapes";
  import { prefersReducedMotion } from "./appearance";
  import { LECTURE, SlideShow, TOP, laidOut, middleSlide, pictureOf, type Slide } from "./ink/slides";
  import NibMenu from "./ink/NibMenu.svelte";
  import BoxFlight from "./ink/BoxFlight.svelte";
  import Foot from "./ink/Foot.svelte";
  import NeatHandle from "./ink/NeatHandle.svelte";
  import { Listening, Neatening, Replaying, Turning, Winking, type Host, type Show } from "./ink/shows.svelte";
  import { Hand, LAVENDER, type Shown } from "./ink/hand.svelte";
  import HandLayer from "./ink/HandLayer.svelte";
  import { readPage } from "./ink/oldPages";
  import { parsed } from "./ink/formula";
  import { marksOf } from "./ink/lines";
  import { placesOf } from "./ink/places";
  import { bendsOf, setOver } from "./ink/print";
  import { sought } from "./ink/sought.svelte";
  import { shown } from "./rika/shown.svelte";
  import type { Room } from "./ink/marks";
  import { Asking } from "./ink/asking.svelte";
  import AskLayer from "./ink/AskLayer.svelte";
  import { pictureOf as pictureOfSpot } from "./ink/spotPicture";
  import { Copying } from "./ink/copying.svelte";
  import CleanCopy from "./ink/CleanCopy.svelte";
  import { hearing } from "./ink/hearing.svelte";
  import { listensFrom, soundOf, type Sound } from "./ink/sound";
  import FormulaSheet, { type Formula } from "./ink/FormulaSheet.svelte";
  import { pdfOf, printLetter, saveLetter } from "./ink/letterPaper";
  import { boxed, held, verdict } from "./ink/boxes";
  import { loadClasses } from "./noteClasses";
  import { talkClock } from "./rika/rika";
  import { chosen, type Sized } from "./ink/chosen.svelte";
  import { Buttons, type Hands } from "./ink/buttons.svelte";
  import PenButtons from "./ink/PenButtons.svelte";
  import { otherPen, type Pen } from "./ink/otherPen";
  import { PLAIN } from "./ink/ring";
  import { Unwriting } from "./ink/unwrite";
  import { Telling } from "./ink/wall";
  import { wall, writtenOf } from "./ink/wall.svelte";
  import Beside from "./classes/Beside.svelte";
  import { titleOf, type Meeting } from "./classes/meeting";
  import { makeClassPage, watchSlides, type Found } from "./classes/page.svelte";
  import { drawn as drawnPages } from "./notes/drawn.svelte";
  import Edge from "./notes/Edge.svelte";
  let {
    open, fresh = false, meeting = null, onopened, onchanged,
    revision = 0, demo = false, notebook = 0, pages = [], notebooks = [], allowAi = false, full = false, onedge,
  }: KindProps & {
    revision?: number;
    demo?: boolean;
    /** With `open` null: the page of this meeting, which is made with the first stroke. */
    meeting?: Meeting | null;
    /** Where a new page goes; 0: a new notebook. */
    notebook?: number;
    pages?: PageSummary[];
    notebooks?: Notebook[];
    /** Whether AI may read what is selected on a canvas. */
    allowAi?: boolean;
    /** It has the whole screen. */
    full?: boolean;
    /** What waits above the top edge in full screen is wanted: a finger is on the canvas, or the page was turned. */
    onedge?: () => void;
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
    /** What moves or grows: what is picked, and what its boxes hold. */
    moves?: string[];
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
  function finishActiveGesture() {
    for (const id of [...pointers.keys()]) finishPointer(id);
  }
  function resetNavigationContacts() {
    for (const id of consumedPointers) if (canvas?.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    consumedPointers.clear(); edgeTap=lastEdgeTap=null;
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
      onedge?.();
    } finally { tabSwitchPending = false; }
  }
  const PAGE_MODES = [{ value: "text", label: "Write" }, { value: "canvas", label: "Canvas" }, { value: "map", label: "Map" }];
  /** Switches the page mode; leaving Map first saves the map, and stays if it cannot. */
  async function setMode(mode: NoteMode): Promise<boolean> {
    if (mode === noteMode) return true;
    // To type on the page of a class or to map it, there has to be one.
    if (pageId < 0 && !(await makeReal(true))) return false;
    if (noteMode === "map" && mapEditor && !(await mapEditor.flush())) {
      error ||= "The map could not save. Retry before leaving Map.";
      return false;
    }
    finishActiveGesture();
    endShow();
    copying.stop();
    noteMode = mode;
    if (mode !== "map") mapStatus = null;
    return true;
  }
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
  // Coming to full screen and leaving it, a stroke under way ends, and what was drawn is stored.
  $effect(() => {
    void full;
    untrack(() => {
      if (!pageId) return;
      finishActiveGesture();
      resetNavigationContacts();
      void saveContent();
      void saveView();
    });
  });
  // There the keyboard is the canvas's.
  $effect(() => {
    if (full && pageId && noteMode === "canvas") untrack(() => { if (!workspace?.querySelector(".canvas-side")?.contains(document.activeElement)) canvas?.focus({ preventScroll: true }); });
  });
  useFocus(() => pageId > 0 ? { kind: "note_page", id: pageId, title: shownTitle(title.trim()) || "Untitled",
    detail: notebooks.find((book) => book.id === notebookId)?.title || undefined } : null);
  // Never changed in place: what is another object is what changed, and only that is drawn and saved again.
  let doc = $state.raw<CanvasDocument>(emptyDocument()),
    view = $state.raw<Viewport>({ x: 0, y: 0, zoom: 1 });
  let tool = $state<Tool>("pen"),
    color = $state(CANVAS_INK),
    fillColor = $state("#fff2a8"),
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
  /** A canvas is shown: it has the full screen button in its corner. */
  export const isCanvas = () => !!pageId && noteMode === "canvas";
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
  /** Something was picked, or an answer stood there, when it began: a tap only lets go of that. */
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
  let ink = $state(CANVAS_INK), paper = $state(getComputedStyle(document.documentElement).getPropertyValue("--solid-void").trim()), accent = $state(""), seeThrough = $state(false);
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
  /** Each tool keeps its own size, and each pen: a fine line, a broad marker, a roomy eraser. */
  const sized = $derived<Sized>(tool === "highlighter" || tool === "eraser" ? tool : chosen.nib);
  const lineWidth = $derived(chosen.size(sized));
  const strokeSizes = $derived(sized === "highlighter" ? [10, 17, 24] : sized === "eraser" ? [6, 12, 24] : [2, 4, 8]);
  /** The papers there are; one from before stands among them only on a page that has it. */
  const papers = $derived([["blank", "Plain"], ["engineering", "Engineering pad"], ["lined", "Lined"], ["grid", "Grid"], ["dotted", "Dotted"], ["cornell", "Cornell"], ["slides", "Slides…"]]
    .filter(([value]) => ["blank", "engineering", "slides"].includes(value) || value === doc.background).map(([value, label]) => ({ value, label })));
  const TAGS = [
    { value: "", label: "No tag" }, { value: "todo", label: "To-do" }, { value: "important", label: "Important" },
    { value: "question", label: "Question" }, { value: "definition", label: "Definition" },
  ];
  function chooseTool(id: Tool) {
    finishActiveGesture();
    tool = id;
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
  const NO_SLIDES: readonly Slide[] = [];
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
    // The page of a class is stored with its first stroke.
    saveTimer = setTimeout(() => void saveContent(), pageId < 0 ? 0 : 650);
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
    endShow();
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
    if (pageId < 0 && !(await makeReal())) return;
    if (gesture) return;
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
    if (pageId < 0) return;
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
    endShow();
    copying.end();
    await saveContent();
    await saveView();
    await noteOutline?.flush();
    if (dirty) { error ||= "Save or export these local edits before switching pages."; return; }
    // What was still to be read of the page he leaves.
    if (hand.on && pageId > 0 && id !== pageId) void readPage(pageId);
    if (id !== pageId) { pictureIt(); rewrites.clear(); }
    opening = load(id);
    await opening;
  }
  async function load(id: number) {
    const asked = open;
    loading = true;
    error = "";
    try {
      const page = await api<Page>(`/notes/pages/${id}`);
      const blockData = await api<BlocksResult>(`/notes/pages/${id}/blocks`), other = id !== pageId;
      // Another one was asked for meanwhile: that one opens next.
      if (open !== asked) return;
      refused = 0;
      if(page.revision!==blockData.revision)throw new Error("Page changed while opening; open it again to load one consistent revision.");
      outlineText=blockData.blocks.map(block=>block.text).join("\n");blockReferences=blockData.references;citationCounts=blockData.citation_counts;
      originals=[];
      void api<{originals:typeof originals}>(`/documents/originals?page_id=${id}`).then(result=>{if(pageId===id)originals=result.originals;}).catch(()=>{});
      begins = null;
      take(page);
      void api(`/notes/pages/${page.id}/organize`,{visited:true}).catch(()=>{});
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
      // What is on the page is what shows: a page that is only drawn never looks empty. One with both, or neither, keeps the mode.
      const drawn = doc.elements.length > 0 || !!doc.slides?.length, written = !!outlineText.trim();
      if (other && noteMode !== "map" && drawn !== written) noteMode = drawn ? "canvas" : "text";
      void hand.open();
    } catch (cause) {
      if (open !== asked) return;
      error = (cause as Error).message;
      refused = id;
    } finally {
      loading = false;
      if (open === asked) onopened(pageId || null, title);
    }
  }
  function take(page: Page) {
    pageId = page.id;
    pageSubject = page.subject_id ?? null;
    notebookId = page.notebook_id;
    title = page.title;
    pageUpdated = page.updated_at ?? "";
    pageRevision = page.revision;
    viewRevision = page.viewport_revision;
    doc = kept = page.document;
    view = page.viewport;
    // Ink that was fresh when the page was left has settled.
    born.clear();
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
  }

  // ── The page of a class, before anything is on it (lib/classes) ─────────
  /** The meeting whose page stands here since it was empty. While nothing is stored of it, `pageId` is -1. */
  let begins = $state.raw<Meeting | null>(null), begun = $state(false);
  /** The canvas has the keyboard without anyone having gone to it by key: no ring says so. */
  let quiet = $state(false);
  /** The slides that came by themselves; they are kept with the first stroke. */
  let offered: readonly Slide[] | undefined;
  /** They are on their way under the page. */
  let arrives: ReturnType<typeof setInterval> | undefined;
  function stand(next: Meeting) {
    endShow();
    copying.end();
    pictureIt();
    error = "";
    begins = next;
    begun = false;
    offered = undefined;
    take({ id: -1, notebook_id: notebook, title: titleOf(next), revision: 1, viewport_revision: 1, document: emptyDocument(), viewport: { x: 0, y: 0, zoom: 1 }, subject_id: next.subject });
    outlineText = "";
    noteMode = "canvas";
    quiet = true;
  }
  let making: Promise<boolean> | null = null;
  /** Makes the page of the class. `bare`: also with nothing on it. */
  const makeReal = (bare = false) => (making ??= makePage(bare).finally(() => (making = null)));
  async function makePage(bare: boolean): Promise<boolean> {
    if (!bare && !doc.elements.length && doc.slides === offered && !outlineText) { dirty = false; return false; }
    try {
      const page = await makeClassPage<Page>(begins!, notebook, doc.slides);
      pageId = page.id;
      pageSubject = page.subject_id;
      notebookId = page.notebook_id;
      pageRevision = page.revision;
      viewRevision = page.viewport_revision;
      kept = page.document;
      begun = true;
      if (doc !== kept) dirty = true;
      try { sessionStorage.removeItem(recoveryKey(-1)); } catch { /* It names no page. */ }
      onopened(page.id, title);
      scheduleView();
      return true;
    } catch (cause) {
      error = (cause as Error).message;
      blocked = true;
      saveStatus = "Save failed — local edits preserved; export or retry";
      return false;
    }
  }
  /** The slides of the meeting come up under the empty page. */
  function underlay({ file, pages }: Found) {
    if (pageId >= 0 || begun || gesture || doc.slides?.length) return;
    doc = kept = { ...doc, slides: laidOut(file, pages, [], [], LECTURE) };
    offered = doc.slides;
    const rests = { x: 0, y: 0, zoom: 1 };
    if (prefersReducedMotion()) { view = rests; return; }
    // Out of sight until the first is drawn.
    view = { ...rests, y: height };
    const since = performance.now();
    arrives = setInterval(() => {
      if (!slides.shown[0]?.pieces.length && performance.now() - since < 5000) return;
      clearInterval(arrives);
      arrives = undefined;
      glide = { from: view, to: rests, began: performance.now(), long: 700 };
      requestPaint(false);
    }, 40);
  }
  /** The pen was quicker: he writes on what he sees. */
  function writesFirst() {
    if (pageId >= 0) return;
    if (arrives) {
      clearInterval(arrives);
      arrives = undefined;
      const { slides: _, ...rest } = doc;
      doc = kept = rest;
      offered = undefined;
      view = { x: 0, y: 0, zoom: 1 };
    } else if (glide) view = glide.to;
    glide = null;
  }
  $effect(() => {
    const next = begins;
    if (!next || begun || pageId >= 0 || !pane.active) return;
    return untrack(() => watchSlides(next, underlay));
  });
  /** What this page looks like, for finding it along the edge. */
  function pictureIt() {
    if (pageId > 0 && !dirty && doc.elements.some(isStroke)) void drawnPages.make(pageId, { document: doc, revision: pageRevision });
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
  async function createPage() {
    await opening;
    if (!(await beforeSwitch())) return;
    try {
      const notebook_id = notebook || (await api<Notebook>("/notes/notebooks", { title: "Notes" })).id;
      const page = await api<Page>("/notes/pages", { notebook_id, title: "Untitled page" });
      onchanged();
      await openPage(page.id,false,true);
      await tick();
      if (pageId === page.id && noteMode === "text") titleField?.select();
    } catch (cause) {
      error = (cause as Error).message;
    }
  }
  function applyUndo(redo = false) {
    if (gesture) cancelGesture();
    endShow();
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
    const before = doc;
    doc = next;
    hand.turned(before, next);
    hand.wrote();
    selected = selected.filter((id) => doc.elements.some((e) => e.id === id));
    scheduleContent();
  }
  /** The eraser's radius in screen px: its own size, also for the pen's eraser end. */
  const eraserRadius = () => chosen.size("eraser");
  function eraseAt(p: Point) {
    // What is left of a stroke is as old as it.
    doc = erased(doc, p, eraserRadius() / view.zoom, chosen.eraser === "precise", (e, left) => { if (born.has(e.id)) for (const piece of left) born.set(piece.id, born.get(e.id)!); });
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
    writesFirst();
    hover = freed = null;
    hand.point(null);
    hand.unlight();
    hand.asked = null;
    if (!copying.shown) copying.end();
    const press = event.pointerType === "pen" ? buttons.press : pressOf(event, pen.near, penOnly);
    sheetOpen = false;
    endFlight();
    // He goes on writing: what played is over, and he writes where he looks.
    const answered = !!asking.now;
    if (press !== "ignore" && press !== "pan") { heard = !!listening; endShow(true); }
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
    const side = event.pointerType === "pen" && full ? noteTabEdge(screen, width, height) : 0;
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
        gesture = { ...base, mode: "resize", box: picked, moves: carried(selected) };
        return;
      }
      if (mode !== "select" && p[0] > picked.x - slack && p[0] < picked.x + picked.w + slack && p[1] > picked.y - slack && p[1] < picked.y + picked.h + slack) {
        gesture = { ...base, mode: "move", moves: carried(selected) };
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
        gesture = { ...base, mode: "move", selected: [...selected], moves: carried(selected) };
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
      letsGo = selected.length > 0 || answered;
      if (selected.length) selected = [];
      return;
    }
    const [x, y] = snapped(p);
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
  /** On the lines of the paper, where the page says so. */
  function snapped([x, y]: Point | [number, number]): [number, number] {
    const step = gridStep(doc);
    return doc.snap ? [Math.round(x / step) * step, Math.round(y / step) * step] : [x, y];
  }
  /** Ink stays out of the document until the pen lifts: it is wet, and drawn over the page. */
  function startInk(event: PointerEvent) {
    endPull();
    freed = null;
    if (!own) otherPen.wrote();
    const rect = canvas!.getBoundingClientRect(), now = view, half = (lineWidth * now.zoom) / 2, edge = ruler && edgeAt(ruler, event.clientX - rect.left, event.clientY - rect.top);
    const nib = tool === "highlighter" ? "band" : chosen.nib, [px, py] = world(event.clientX - rect.left, event.clientY - rect.top, now);
    // The words under the marker keep their colour while it goes over them, too.
    wetCanvas!.style.mixBlendMode = nib === "band" ? { "source-over": "", lighten: "lighten", multiply: "multiply" }[wetBlend(doc, slides.shown, px, py, paper)] : "";
    live = new Writing(wetCanvas!, { nib, width: lineWidth, color: strokeColor({ kind: nib === "band" ? "highlighter" : "pen", color, nib }, paper, 0) }, 1 / now.zoom, event, (sample) => {
      const x = sample.clientX - rect.left, y = sample.clientY - rect.top, at = edge ? along(edge, x, y, half) : [x, y];
      return [(at[0] - now.x) / now.zoom, (at[1] - now.y) / now.zoom];
    }, () => requestPaint(false), doc.background === "engineering" ? SQUARE : 0, { of: (line) => asking.asks(line, 1 / now.zoom), color: LAVENDER });
  }
  /** The stroke joins the page; the wet one goes in the same picture. One that let go of what was picked, or struck something out, does not. */
  function dryInk(event?: PointerEvent) {
    const wet = live!, { start: [x, y], stroke, fine, cleaned } = wet, { nib } = stroke, { samples, scribbled, tap } = wet.end(event);
    drying = wet;
    live = null;
    requestPaint(false);
    if (wet.asking) { asking.loop(wet.line, fine, width); return; }
    if (tap && letsGo) return;
    if (tap && (hand.press([x, y]) || touchWord([x, y, 1]))) return;
    if (!tap) wrote = performance.now();
    const struck = scribbled ? struckBy(doc, wet, samples) : null;
    if (struck?.size) { doc = removeElements(doc, struck); return; }
    const line = nib === "band" && !cleaned ? straightened(samples, fine) : null;
    const e = inkOf(wet, line ?? samples, layerId, color);
    doc = { ...doc, elements: [...doc.elements, e] };
    if (line && !prefersReducedMotion()) pull = new Pull(wetCanvas!, e, stroke, fine, [x, y], samples, line);
    if (INKS[nib].settles) { born.set(e.id, performance.now()); settle(); }
  }
  /** What he erases and writes again right after stays with the page, out of sight, for the night before an exam. */
  const rewrites = new Rewrites((at, strokes) => { void api(`/notes/pages/${pageId}/rewritten`, { at, strokes }).catch(() => { /* It is not missed. */ }); });
  /** When each stroke of fresh ink was written; none of it is saved. */
  const born = new Map<string, number>();
  const ageOf = (e: CanvasElement) => { const at = born.get(e.id); return at === undefined ? 1 : Math.min(1, (performance.now() - at) / SETTLES); };
  /** Fresh ink is drawn again once a second, which is as often as its shade changes by what can be seen; never while the pen is down for less than four. */
  let settling: ReturnType<typeof setTimeout> | undefined, settledAt = 0;
  function settle() {
    settling ??= setTimeout(() => {
      settling = undefined;
      if (live && performance.now() - settledAt < 4000) return settle();
      settledAt = performance.now();
      repaint(doc.elements.filter((e) => born.has(e.id)));
      for (const [id, at] of born) if (settledAt - at >= SETTLES) born.delete(id);
      if (born.size) settle();
    }, live ? 250 : 1000);
  }
  function pointerMove(event: PointerEvent) {
    if (consumedPointers.has(event.pointerId)) { event.preventDefault(); return; }
    if (telling && canvas) telling.pen(event.clientY - canvas.getBoundingClientRect().top);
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
    if (freed && Math.hypot(screen[0] - freed[0], screen[1] - freed[1]) > 6) startInk(event);
    if (gesture.mode === "draw" && live) {
      live.move(event);
      if (begins && Math.hypot(dx, dy) > 4) begun = true;
      if (live.full) { dryInk(); startInk(event); }
    } else if (gesture.mode === "draw") {
      const e = doc.elements.find((e) => e.id === gesture!.id);
      if (!e) return;
      const [endX, endY] = snapped(p),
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
      const [mx, my] = snapped([dx, dy]);
      if (!mx && !my && doc === gesture.before) return;
      doc = {
        ...doc,
        elements: gesture.before.elements.map((e) =>
          gesture!.moves!.includes(e.id)
            ? { ...e, x: e.x + mx, y: e.y + my }
            : e,
        ),
      };
    } else if (gesture.mode === "space") {
      // Everything below the line makes room, or closes up to what is above it.
      // Slides go along: what is written on them stays on them.
      const { before, start } = gesture, from = start[1], below = (e: Bounds) => e.y + e.h / 2 > from, moves = new Set<Bounds>([...before.elements.filter((e) => editable(e, before) && below(e)), ...(before.slides ?? []).filter(below)]);
      const step = paperPattern(before) === "blank" ? 1 : gridStep(before), room = Math.min(Infinity, ...[...moves].map((e) => e.y)) - from, by = Math.max(-Math.max(0, room), Math.round(dy / step) * step);
      overlay = levelLine(from + by);
      const down = <T extends Bounds>(e: T): T => (moves.has(e) ? { ...e, y: e.y + by } : e);
      if (by || doc !== before) doc = by ? { ...before, elements: before.elements.map(down), ...(before.slides && { slides: before.slides.map(down) }) } : before;
    } else if (gesture.mode === "resize") {
      const b = gesture.box!, inkOnly = selectedElements.every(isStroke);
      // Writing keeps its proportions; Shift lets go of them.
      const k = Math.max(10 / Math.max(b.w, b.h, 1), Math.max((b.w + dx) / Math.max(b.w, 1), (b.h + dy) / Math.max(b.h, 1)));
      const next = inkOnly && !event.shiftKey ? { ...b, w: b.w * k, h: b.h * k } : { ...b, w: Math.max(10, b.w + dx), h: Math.max(10, b.h + dy) };
      doc = {
        ...doc,
        elements: gesture.before.elements.map((e) =>
          gesture!.moves!.includes(e.id) && editable(e, gesture!.before)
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
      if (g.mode === "draw") collect();
      const added = g.mode === "draw" && doc.elements.length > g.before.elements.length ? doc.elements[doc.elements.length - 1] : undefined;
      hand.wrote(added);
      if (added) rewrites.wrote(added); else rewrites.took(g.before, doc);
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
    endPull();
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
    view = fit([...(doc.slides ?? []), ...doc.elements], width, height);
    scheduleView();
  }
  /** A hovering pen (or a mouse with the eraser) shows the nib or the eraser it will come down with. */
  function followHover(event: PointerEvent) {
    if (canvas && !pointers.size && pageId && event.pointerType !== "touch" && !show) { const [x, y] = localPoint(event); hand.point(world(x, y, view)); }
    const press = event.pointerType === "pen" ? buttons.press : "tool", eraser = press === "erase" || (press === "tool" && tool === "eraser");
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
    // What Rika wrote keeps her colour.
    const his = (e: CanvasElement) => selected.includes(e.id) && editable(e, doc) && !e.by;
    if (doc.elements.some(his)) commit({ ...doc, elements: doc.elements.map((e) => (his(e) ? { ...e, color: next } : e)) });
  }
  function copySelected() {
    const ids = new Set(carried(selected));
    // A connector goes along only with both of its ends.
    if (ids.size) copied = { elements: doc.elements.filter((e) => ids.has(e.id)).filter((e) => e.kind !== "connector" || (ids.has(e.from!) && ids.has(e.to!))), times: 0 };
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
    const before = doc;
    commit(removeElements(doc, ids));
    rewrites.took(before, doc);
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
      endShow();
      copying.end();
      hand.unlight();
      hand.asked = null;
      sheetOpen = false;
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
        if (event.key.toLowerCase() === "a") {
          event.preventDefault();
          event.stopPropagation();
          selected = doc.elements.filter((e) => editable(e, doc)).map((e) => e.id);
          return;
        }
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
    if (event.key.toLowerCase() === "m") {
      formulaSheet?.toggle();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key.toLowerCase() === "g") {
      edge?.toggle();
      event.preventDefault();
      event.stopPropagation();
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
  /** A file that was chosen or let go on the page: a PDF becomes slides under the pen, a picture an element among the others. */
  async function addFile(file: File | undefined) {
    if (!file || !pageId || busy) return;
    const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!pdf && file.size > 12 * 1024 * 1024) {
      error = "A picture can have up to 12 MB.";
      return;
    }
    const layer = doc.layers.find((l) => l.id === layerId);
    if (!pdf && (!layer?.visible || layer.locked)) {
      error = "Choose a visible unlocked layer before importing.";
      return;
    }
    busy = true;
    error = "";
    operationStatus = pdf ? "Reading the slides…" : "Reading the picture…";
    const page = pageId;
    try {
      if (pdf) {
        const { file: id, pages } = await api<{ file: string; pages: [number, number][] }>("/notes/slides", { data: await base64(file), name: file.name.slice(0, 180) });
        if (pageId !== page) return;
        const added = laidOut(id, pages, [...(doc.slides ?? []), ...doc.elements], doc.slides);
        commit({ ...doc, background: "blank", slides: [...(doc.slides ?? []), ...added] });
        // The first of them where the page begins, at its own size.
        view = { x: 0, y: TOP - added[0].y, zoom: 1 };
        scheduleView();
      } else {
        const { attachments: [picture] } = await awaitImport<{ attachments: { id: string; width: number; height: number }[] }>(await api("/notes/attachments", { data: await base64(file), name: file.name }));
        if (pageId !== page) return;
        const centre = world(width / 2, height / 2, view), w = Math.min(800, picture.width), h = (picture.height * w) / picture.width;
        const e: CanvasElement = { id: uid(), kind: "image", layer: layerId, x: centre[0] - w / 2, y: centre[1] - h / 2, w, h, color, fill: "none", width: 1, attachment: picture.id };
        commit({ ...doc, elements: [...doc.elements, e] });
        selected = [e.id];
      }
    } catch (cause) {
      error = (cause as Error).message;
    } finally {
      busy = false;
      operationStatus = "";
    }
  }
  function takeFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement, file = input.files?.[0];
    input.value = "";
    void addFile(file);
  }
  let slidesFile = $state<HTMLInputElement>();
  /** Plain or squares in place of slides takes them off the page; Undo brings them back. */
  function choosePaper(next: string) {
    if (next === "slides") { slidesFile?.click(); return; }
    const { slides: _, ...rest } = doc;
    commit({ ...rest, background: next as CanvasDocument["background"] });
  }
  /** The slide in the middle of the page, which the menu can turn back to its own colours. */
  const middle = $derived(doc.slides?.length ? middleSlide(doc.slides, view, width, height) : -1);
  const turnSlide = () => commit({ ...doc, slides: doc.slides!.map((slide, i) => { if (i !== middle) return slide; const { own, ...rest } = slide; return own ? rest : { ...rest, own: true }; }) });
  // What the desktop window hands over, and in a browser what is let go on the page.
  $effect(() => stage && onFiles((files, at, large) => { if (!pane.active || !at) return; if (large.length) error = `${large[0]} is too large.`; else void addFile(files[0]); }, stage));
  /** A slide's picture for an export, twice as fine as on the page. */
  const slidePicture = async (slide: Slide) => `data:image/png;base64,${await fetchBase64(pictureOf(slide, !slide.own && !lightPaper(paper), Math.round(slide.w * 2)))}`;
  async function fetchBase64(path: string): Promise<string> {
    const response = await apiFetch(path);
    if (!response.ok) throw new Error("A picture or slide of this page is missing; export stopped");
    return base64(await response.blob());
  }
  /** The page's slides with what is written on and beside them, as a PDF. */
  const exportPDF = async () => pdfOf(sixDigits(paper), await sheetsOf(doc, paper, slides.shown));
  async function exportPage(kind: "json" | "svg" | "png" | "pdf") {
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
          const data = await fetchBase64(`/notes/attachments/${id}`);
          bytes += data.length * 0.75;
          if (bytes > 12 * 1024 * 1024)
            throw new Error(
              "Portable page exceeds 12 MiB of references. Split references across pages.",
            );
          attachments.push({ id, name: "Reference.png", data });
        }
        for (const id of new Set(doc.slides?.map((slide) => slide.file)))
          attachments.push({ id, name: "Slides.pdf", data: await fetchBase64(`/notes/slides/${id}`) });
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
                  document: hisOwn(doc),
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
      } else if (kind === "pdf") {
        downloadBlob(await exportPDF(), `${name}.pdf`);
      } else {
        const svg = await exportSVG(doc, paper, slides.shown, slidePicture);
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
  const menu = $derived<OverflowItem[]>(pageId <= 0 ? [] : [
    { label: "Mind map", checked: noteMode === "map", onselect: () => void setMode(noteMode === "map" ? "text" : "map") },
    ...(noteMode === "text" ? [
      { label: "Outline", checked: !outlineOff, onselect: toggleOutline },
      { label: mirrors.list.length ? "Browser mirror (live)" : "Browser mirror", checked: mirrorOpen, onselect: () => { mirrorOpen = !mirrorOpen; } },
    ] : []),
    { separator: true },
    ...(noteMode === "map" ? [] : [{ label: "Find in page…", onselect: () => { findOpen = true; } }]),
    { label: "Connections…", onselect: () => { connectionsOpen = true; } },
    { label: "History…", onselect: () => { historyOpen = true; } },
    ...(noteMode === "canvas" ? [
      ...(doc.slides?.length ? [{ label: "Export as PDF", disabled: busy, onselect: () => void exportPage("pdf") }] : []),
      { label: "Export as PNG", disabled: busy, onselect: () => void exportPage("png") },
      { label: "Export as SVG", disabled: busy, onselect: () => void exportPage("svg") },
      { label: "Pen check…", onselect: () => { penCheck = true; } },
    ] : []),
    { label: "Export page file", disabled: busy, onselect: () => void exportPage("json") },
  ]);
  usePageMenu(() => menu);
  let penCheck = $state(false);
  const toggleRuler = () => { ruler = ruler ? null : { x: width / 2, y: height / 2, turn: 0 }; };
  // ── The two buttons of the pen (ink/buttons.svelte.ts) ───────────────────
  /** Where the ruler let go of the line: the hand's own begins once it has gone on from there. */
  let freed: Point | null = null;
  /** His own pen, while he writes with the other one. */
  let own: { tool: Tool; nib: Pen["nib"]; color: string } | null = null;
  /** The page on its way back in time. */
  let back: Unwriting | null = null;
  const hands: Hands = {
    down: pointerDown, move: pointerMove, up: pointerUp, at: (event) => localPoint(event), capture,
    quiet() { hover = null; hand.point(null); },
    take(what) {
      if ("nib" in what) { chosen.nib = what.nib; chooseTool("pen"); }
      else if ("tool" in what) chooseTool(what.tool);
      else { pickColor(what.colour); if (!selected.length && tool !== "pen" && tool !== "highlighter") chooseTool("pen"); }
    },
    ask([x, y]) { const [px, py] = world(x, y, view); canvas?.dispatchEvent(new CustomEvent("kitty:ask", { bubbles: true, detail: { x: px, y: py } })); },
    other(on) {
      if (on) own = { tool, nib: chosen.nib, color };
      const next = on ? otherPen.of(tool) : own!;
      tool = next.tool; chosen.nib = next.nib; color = next.color;
      if (!on) own = null;
    },
    rule(on, event) {
      if (!live || gesture?.mode !== "draw") return;
      if (on) return live.rule(event);
      dryInk();
      freed = localPoint(event);
    },
    back(px) {
      if (!back) {
        if (px < 2 || gesture || !pageId) return;
        const next = new Unwriting(doc.elements.filter((e) => editable(e, doc)), host);
        if (next.empty) return;
        endShow(true);
        startShow((back = next));
      }
      if (show === back) back.pull(px);
    },
    rest() {
      const past = back;
      back = null;
      if (!past || show !== past) return;
      endShow(true);
      const before = doc, { taken } = past;
      if (!taken.size) return;
      commit(removeElements(doc, taken));
      hand.turned(before, doc);
      hand.wrote();
      rewrites.took(before, doc);
    },
  };
  const buttons = new Buttons(hands);
  $effect(() => { const now = { tool, nib: chosen.nib, color }; if (pane.active && !own && (now.tool === "pen" || now.tool === "highlighter")) otherPen.holds(now as Pen); });
  // ── Neater, and the page as it was written ──────────────────────────────
  let show = $state.raw<Show | null>(null);
  const neatening = $derived(show instanceof Neatening ? show : null), replaying = $derived(show instanceof Replaying ? show : null), listening = $derived(show instanceof Listening ? show : null);
  let neatHandle = $state<ReturnType<typeof NeatHandle>>(), foot = $state<ReturnType<typeof Foot>>();
  /** The line at the foot stays a moment when what it showed is over; `bars`: it was a sound. */
  let stays = $state.raw<{ bars?: readonly number[]; going: boolean } | null>(null), fading: ReturnType<typeof setTimeout> | undefined;
  /** Where he looked before the page began to follow what plays. */
  let looked: Viewport | null = null;
  const host: Host = {
    over: () => wetCanvas!, paper: () => paper, colour: (e) => strokeColor(e, paper),
    again: (what) => { if (what) repaint(what); else requestPaint(false); },
    follow: (e) => {
      const { x, y, w, h } = markBox(e), left = x * view.zoom + view.x, top = y * view.zoom + view.y, right = left + w * view.zoom, bottom = top + h * view.zoom;
      if ((left >= 0 && right <= width && top >= 0 && bottom <= height - 60) || (glide && performance.now() - glide.began < GLIDES)) return;
      const to = { ...view, x: left >= 0 && right <= width ? view.x : view.x + width * 0.15 - left, y: top >= 0 && bottom <= height - 60 ? view.y : view.y + height * 0.3 - top };
      if (prefersReducedMotion()) view = to; else glide = { from: view, to, began: performance.now() };
    },
  };
  const GLIDES = 280;
  let glide: { from: Viewport; to: Viewport; began: number; long?: number } | null = null;
  function glideOn() {
    const { from, to, began, long = GLIDES } = glide!, u = Math.min(1, (performance.now() - began) / long), part = 1 - (1 - u) ** 3;
    view = { ...view, x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
    if (u === 1) glide = null;
  }
  function startShow(next: Show) {
    finishActiveGesture();
    endPull();
    selected = [];
    sheetOpen = false;
    show = next;
    looked = view;
    wetCanvas!.style.mixBlendMode = "";
    repaint("all");
  }
  /** The page as it is again. `here`: it stays where he looks now. */
  function endShow(here = false) {
    asking.letGo();
    if (!show) return;
    show.end?.();
    show = null;
    glide = null;
    const over = wetCanvas?.getContext("2d");
    over?.setTransform(1, 0, 0, 1, 0, 0);
    over?.clearRect(0, 0, wetCanvas!.width, wetCanvas!.height);
    if (looked && looked !== view) { if (!here) view = looked; scheduleView(); }
    looked = null;
    repaint("all");
  }
  /** Makes what is picked neater, or all of the page, and leaves the handle to pull it back by. */
  function makeNeater(ids: string[] | null) {
    const before = doc, next = new Neatening(doc, ids, host, (made) => {
      // However often it is pulled, it is one step to undo.
      if (doc === before && made !== before) remember(before);
      else if (made === before && undoStack[undoStack.length - 1] === before) undoStack = undoStack.slice(0, -1);
      doc = made;
      scheduleContent();
    });
    if (next.empty) return;
    startShow(next);
    next.enter();
    requestAnimationFrame(() => neatHandle?.focus());
  }
  function lingers(bars?: readonly number[]) {
    clearTimeout(fading);
    stays = { bars, going: false };
    fading = setTimeout(() => { stays = { bars, going: true }; fading = setTimeout(() => (stays = null), 300); }, 1600);
  }
  function playBack() {
    endShow();
    const seen = new Set(doc.layers.flatMap((layer) => (layer.visible ? [layer.id] : [])));
    clearTimeout(fading);
    stays = null;
    const next = new Replaying(doc.elements.filter((e) => seen.has(e.layer)), host, () => { endShow(); lingers(); });
    if (!next.plan.steps.length) return;
    startShow(next);
    requestAnimationFrame(() => foot?.focus());
  }
  function footKey(event: KeyboardEvent) {
    const plays = replaying ?? listening;
    if (!plays) return;
    // Five seconds of what was said, or a little of the page.
    const at = replaying ? replaying.now / replaying.plan.total : plays.now / listening!.sound.long, little = replaying ? 0.02 : 5000 / listening!.sound.long;
    const step = { ArrowRight: little, ArrowLeft: -little, PageUp: 0.1, PageDown: -0.1 }[event.key];
    if (step) plays.seek(Math.max(0, Math.min(1, at + step)));
    else if (event.key === " ") plays.toggle();
    else if (event.key === "ArrowUp" && replaying) replaying.faster(1.5);
    else if (event.key === "ArrowDown" && replaying) replaying.faster(1 / 1.5);
    else if (event.key === "Escape") { endShow(); canvas?.focus({ preventScroll: true }); }
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  // ── What was said meanwhile ─────────────────────────────────────────────
  /** What was recorded on this page, or on another one while this one was written on. */
  let sounds = $state.raw<Sound[]>([]);
  let recordDot = $state<HTMLButtonElement>();
  /** When the last stroke was written, and whether something was being listened to when the pen came down. */
  let wrote = 0, heard = false;
  $effect(() => { hearing.seen = pane.active && noteMode === "canvas" && !!recordDot; return () => { hearing.seen = false; }; });
  $effect(() => {
    void hearing.ended;
    const page = pageId;
    if (page <= 0 || noteMode !== "canvas") { sounds = []; return; }
    untrack(() => {
      const times = doc.elements.flatMap((e) => (isStroke(e) && e.at !== undefined ? [e.at] : [])), from = times.reduce((a, b) => Math.min(a, b), Infinity), to = times.reduce((a, b) => Math.max(a, b), 0);
      api<{ sounds: Sound[] }>(`/notes/sounds?page=${page}&from=${times.length ? from : 0}&to=${to}`).then((found) => { if (page === pageId) sounds = found.sounds; }, () => { /* The page is written on without them. */ });
    });
  });
  $effect(() => { if (hearing.problem) untrack(() => { error = hearing.problem; hearing.problem = ""; }); });
  async function record() {
    if (hearing.page !== null) { lingers(hearing.bars); void hearing.stop(); return; }
    endShow();
    if (pageId < 0 && !(await makeReal(true))) return;
    void hearing.start(pageId);
  }
  const barsOf = (sound: Sound) => sound.bars.map((loud) => loud / 255);
  /** The sounds that were fetched, as the player takes them. */
  const players = new Map<string, HTMLAudioElement>();
  async function playerOf({ id }: Sound): Promise<HTMLAudioElement> {
    let player = players.get(id);
    if (!player) {
      player = new Audio(await apiObjectUrl(`/notes/sounds/${id}`));
      players.set(id, player);
    }
    return player;
  }
  async function listen(sound: Sound, from: number, focus = false) {
    const page = pageId;
    try {
      const player = await playerOf(sound);
      if (page !== pageId || gesture) return;
      endShow(true);
      startShow(new Listening(sound, player, from, doc.elements, sounds, host, () => {
        const next = sounds[sounds.indexOf(sound) + 1];
        endShow();
        if (next) void listen(next, 0); else lingers(barsOf(sound));
      }));
      if (focus) requestAnimationFrame(() => foot?.focus());
    } catch (cause) { error = (cause as Error).message; }
  }
  /** A touch on a word that was written while it was recorded plays what was said then. One right after a stroke is a dot. */
  function touchWord(p: Point): boolean {
    if (!sounds.length || hearing.page !== null || (!heard && performance.now() - wrote < 1200)) return false;
    const word = [...doc.elements].reverse().find((e) => isStroke(e) && soundOf(e, sounds) && hit(e, p, 6 / view.zoom, doc.elements)), sound = word && soundOf(word, sounds);
    if (!sound) return false;
    void listen(sound, listensFrom(word, sound));
    return true;
  }

  // ── What is read of the handwriting ──────────────────────────────────────
  const hand = new Hand({
    id: () => (noteMode === "canvas" ? Math.max(0, pageId) : 0), doc: () => doc, busy: () => !!gesture, revision: () => pageRevision, save: saveContent, again: repaint,
    sight: () => { const [l, t] = world(0, 0, view), [r, b] = world(width, height, view); return { l, t, r, b }; },
    // Every page an Undo leads back to has it in that colour, too: it is no step of its own.
    colour(stroke, to) {
      const was = doc.elements.find((e) => e.id === stroke);
      const inColour = (page: CanvasDocument) => (page.elements.some((e) => e.id === stroke) ? { ...page, elements: page.elements.map((e) => (e.id === stroke ? { ...e, color: to } : e)) } : page);
      undoStack = undoStack.map(inColour);
      redoStack = redoStack.map(inColour);
      doc = inColour(doc);
      scheduleContent();
      if (was && !show && !gesture && !prefersReducedMotion()) { show = new Turning(was, host, () => endShow(true)); looked = null; }
    },
    wink: (shown) => void wink(shown),
  });
  // ── Asking about a spot, and the clean copy ──────────────────────────────
  const asking = new Asking({
    id: () => (noteMode === "canvas" ? Math.max(0, pageId) : 0), elements: () => painted(doc), slides: () => doc.slides ?? NO_SLIDES, view: () => view, size: () => ({ w: width, h: height }), again: repaint,
    picture: (spot) => pictureOfSpot(spot, images, ink, paper, !lightPaper(paper)),
    keep(strokes) { const layer = doc.layers.find((one) => one.id === layerId && one.visible && !one.locked) ?? doc.layers.find((one) => one.visible && !one.locked); if (layer) commit({ ...doc, elements: [...doc.elements, ...strokes.map((e) => ({ ...e, layer: layer.id }))] }); },
  }, hand);
  $effect(() => canvas && asking.listen(canvas));
  const copying = new Copying({ doc: () => doc, view: () => view, size: () => ({ w: width, h: height }), look: (next) => { view = next; if (!copying.wanted) scheduleView(); } }, hand);
  async function copyPDF() {
    busy = true;
    try { downloadBlob(await copying.pdf(shownTitle(title)), `${(title || "Notes").replace(/[^a-zA-Z0-9 _-]/g, "").slice(0, 80) || "Notes"}.pdf`); }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  /** The last formula turns into print for a moment, as long as he does nothing else. */
  async function wink({ line, strokes, room }: Shown) {
    const page = pageId, before = doc, at = view, idle = () => pane.active && noteMode === "canvas" && page === pageId && doc === before && view === at && !show && !gesture && !selected.length && !hand.prints.length && !hand.lit && !sheetOpen && !flight && !asking.now && !copying.wanted;
    const [l, t] = world(0, 0, view), [r, b] = world(width, height, view);
    if (!idle() || room.l < l || room.r > r || room.t < t || room.b > b) return;
    const { parts } = parsed(line.latex!), print = await setOver(parts, room);
    if (!print || !idle()) return;
    const bends = bendsOf(strokes, placesOf(parts, marksOf(strokes)), print);
    if (!idle()) return;
    show = new Winking(bends, print, LAVENDER, host, () => endShow(true));
    looked = null;
    repaint(strokes);
  }
  /** Whether this place can be seen: it is on the screen, and the list of the field does not lie over it. */
  function inSight(room: Room): boolean {
    const l = room.l * view.zoom + view.x, t = room.t * view.zoom + view.y, r = room.r * view.zoom + view.x, b = room.b * view.zoom + view.y, own = canvas!.getBoundingClientRect(), list = document.getElementById("search-results")?.getBoundingClientRect();
    return l > 0 && r < width && t > 0 && b < height && !(list && own.left + l < list.right && own.left + r > list.left && own.top + t < list.bottom && own.top + b > list.top);
  }
  $effect(() => { if (hand.of !== pageId && pageId > 0 && noteMode === "canvas" && !loading) untrack(() => void hand.open()); });
  /** Goes to a place of the page; already in sight, the page stays where it is. True where it moved. */
  function toRoom(room: Room): boolean {
    const zoom = Math.min(view.zoom, (width * 0.8) / Math.max(1, room.r - room.l)), to = { zoom, x: width / 2 - ((room.l + room.r) / 2) * zoom, y: height * 0.42 - ((room.t + room.b) / 2) * zoom };
    const away = room.l * view.zoom + view.x < 20 || room.r * view.zoom + view.x > width - 20 || room.t * view.zoom + view.y < 20 || room.b * view.zoom + view.y > height - 80;
    if (away) view = to;
    canvas?.focus({ preventScroll: true });
    return away;
  }
  $effect(() => {
    const { place } = sought;
    if (!place || place.page !== pageId || loading || !pane.active) return;
    if (noteMode !== "canvas") untrack(() => void setMode("canvas"));
    // While the drawing is not laid out yet it is 1 px wide. He only looks: the page stays as he left it, and Back leads out at once.
    else if (width > 1 && height > 1) untrack(() => { sought.place = null; toRoom(place.room); });
  });
  // Rika shows something on this page: its text or its drawing comes up, and a drawing says where the things on it stand.
  $effect(() => {
    const wanted = shown.page;
    if (!wanted?.lit.length || wanted.page !== pageId || loading || !pane.active) return;
    const mode = wanted.lit.some((name) => name.startsWith("block ")) ? "text" : "canvas";
    if (noteMode !== mode) return untrack(() => void setMode(mode));
    if (mode === "text" || width <= 1 || height <= 1) return;
    const rooms = new Map(wanted.lit.flatMap((name) => {
      const [kind, id] = name.split(" "), box = kind === "node" ? bounds(doc.elements.filter((e) => e.id === id)) : null;
      const room = box ? { l: box.x, t: box.y, r: box.x + box.w, b: box.y + box.h } : hand.shown.find(({ line }) => String(line.id) === id)?.room;
      return room ? [[name, room] as const] : [];
    }));
    if (rooms.size < wanted.lit.length) return;
    untrack(() => {
      const all = [...rooms.values()];
      shown.page = null;
      toRoom({ l: Math.min(...all.map(({ l }) => l)), t: Math.min(...all.map(({ t }) => t)), r: Math.max(...all.map(({ r }) => r)), b: Math.max(...all.map(({ b }) => b)) });
      shown.spot = (name) => {
        const room = rooms.get(name), own = canvas?.getBoundingClientRect();
        return room && own ? { x: own.left + room.l * view.zoom + view.x, y: own.top + room.t * view.zoom + view.y, w: (room.r - room.l) * view.zoom, h: (room.b - room.t) * view.zoom } : null;
      };
    });
  });
  // What the search found on this page: while it is typed it lights up, and once it is opened the page goes to the spot.
  $effect(() => {
    const { opened, typed } = sought, here = hand.of === pageId && !!pageId && !loading && pane.active && hand.shown.length > 0;
    untrack(() => {
      if (!here) { if (pane.active) sought.here = 0; return; }
      if (opened?.hit.page === pageId) {
        sought.opened = null;
        endShow(true);
        const room = hand.light(opened.hit, opened.words, false);
        if (room && toRoom(room)) scheduleView();
        return;
      }
      const hit = typed?.hits.find((one) => one.page === pageId);
      if (hit && (show instanceof Winking || show instanceof Turning)) endShow(true);
      const lit = hit && !show ? hand.light(hit, typed!.words, true) : null;
      if (!lit) hand.unlight(true);
      sought.here = lit && inSight(lit) ? hit!.line : 0;
    });
  });

  // ── The formula sheet of the page's class ────────────────────────────────
  let formulaSheet = $state<ReturnType<typeof FormulaSheet>>();
  let sheetOpen = $state(false), className = $state("");
  /** The boxes of the class's other pages, as they were when they were last asked for. */
  let elsewhere = $state.raw<Formula[]>([]);
  const roomOf = (box: Bounds, elements: CanvasElement[]) => bounds(elements) ?? box;
  /** Of this page as it is now, saved or not. */
  const here = $derived.by((): Formula[] => {
    const shown = new Set(doc.layers.flatMap((layer) => (layer.visible ? [layer.id] : []))), seen = doc.elements.filter((e) => shown.has(e.layer));
    return seen.filter((e) => e.kind === "box").map((box) => { const elements = held(box, seen); return { page: pageId, title: shownTitle(title), box, elements, at: roomOf(box, elements) }; });
  });
  const formulas = $derived([...elsewhere.filter((one) => one.page !== pageId), ...here].filter((one) => one.elements.length).sort((a, b) => (a.box.at ?? 0) - (b.box.at ?? 0)));
  async function loadFormulas(subject: number | null) {
    const page = pageId;
    try {
      const [{ boxes }, classes] = await Promise.all([api<{ boxes: Omit<Formula, "at">[] }>(`/notes/formulas?subject_id=${subject ?? "none"}`), loadClasses()]);
      if (page !== pageId || subject !== pageSubject) return;
      className = classes.find((one) => one.id === subject)?.name ?? "Formulas";
      elsewhere = boxes.map(({ box, elements, ...rest }) => { const own = held(box, elements); return { ...rest, title: shownTitle(rest.title), box, elements: own, at: roomOf(box, own) }; });
    } catch { /* The sheet has this page's own; it asks again when it is opened. */ }
  }
  let asked = "";
  $effect(() => {
    const subject = pageSubject, of = `${pageId} ${subject}`, opened = sheetOpen;
    if (!pane.active || !pageId || noteMode !== "canvas" || (of === asked && !opened)) return;
    asked = of;
    untrack(() => void loadFormulas(subject));
  });
  /** What a box is picked up with: all that it holds. */
  function carried(ids: string[]): string[] {
    const boxes = doc.elements.filter((e) => e.kind === "box" && ids.includes(e.id));
    return boxes.length ? [...new Set([...ids, ...boxes.flatMap((box) => held(box, doc.elements).filter((e) => editable(e, doc)).map((e) => e.id))])] : ids;
  }
  /** A box on its way to the sheet, for as long as that is seen. */
  let flight = $state.raw<{ lines: [number, number][][]; colour: string; formula: Formula; view: Viewport } | null>(null);
  function endFlight() {
    if (!flight) return;
    const { box } = flight.formula;
    flight = null;
    repaint([box]);
  }
  /** The last stroke may have closed a box around a formula: it is collected, as a step of its own, so one Undo takes only that back. */
  function collect() {
    const seen = doc.elements.filter((e) => doc.layers.find((layer) => layer.id === e.layer)?.visible), last = seen[seen.length - 1];
    if (!last) return;
    const rest = seen.slice(0, -1);
    // Drawn with the rectangle tool it is straight already.
    const found = last.kind !== "rect" ? boxed(seen, 1 / view.zoom)
      : last.fill === "none" && last.w > 0 && verdict(last, held(last, rest), rest.filter((e) => !held(last, [e]).length)) === "formula" ? { box: last as Bounds, drawn: [last] } : null;
    if (found) boxUp(found.box, found.drawn);
  }
  function boxUp({ x, y, w, h }: Bounds, drawn: CanvasElement[]) {
    const short = (value: number) => Math.round(value * 100) / 100;
    const box: CanvasElement = { id: uid(), kind: "box", layer: layerId, x: short(x), y: short(y), w: short(w), h: short(h), color: LAVENDER, fill: "none", width: 2.2, at: drawn[0]?.at ?? Date.now() };
    commit({ ...doc, elements: [...doc.elements.filter((e) => !drawn.includes(e)), box] });
    selected = [];
    if (prefersReducedMotion()) { sheetOpen = true; return; }
    const formula = here.find((one) => one.box.id === box.id), lines = drawn.map((e) => (isStroke(e) ? pointsOf(e).map(([px, py]): [number, number] => [px + e.x, py + e.y]) : []));
    if (formula) flight = { lines: lines.filter((line) => line.length), colour: drawn[0] ? strokeColor(drawn[0], paper) : LAVENDER, formula, view: onPixels(view, window.devicePixelRatio || 1) };
  }
  let untaken: ReturnType<typeof setTimeout> | undefined;
  let taken = $state.raw<{ formula: Formula; index: number } | null>(null);
  const keepBox = (formula: Formula, kept: boolean) => api(`/notes/pages/${formula.page}/box`, { id: formula.box.id, kept });
  /** Takes a box off its page, which takes it off the sheet; for a while one press puts it back. */
  async function takeOff(formula: Formula, index: number) {
    try {
      if (formula.page === pageId) commit(removeElements(doc, new Set([formula.box.id])));
      else { await keepBox(formula, false); elsewhere = elsewhere.filter((one) => one.box.id !== formula.box.id); }
      taken = { formula, index };
      clearTimeout(untaken);
      untaken = setTimeout(() => (taken = null), 10_000);
    } catch (cause) { error = (cause as Error).message; }
  }
  async function putBack() {
    const last = taken;
    if (!last) return;
    taken = null;
    try {
      if (last.formula.page === pageId) { if (!doc.elements.some((e) => e.id === last.formula.box.id)) commit({ ...doc, elements: [...doc.elements, last.formula.box] }); }
      else { await keepBox(last.formula, true); elsewhere = [...elsewhere, last.formula]; }
    } catch (cause) { error = (cause as Error).message; }
  }
  /** To where a formula stands: its page, and there the middle of the screen. */
  async function goTo({ page, box }: Formula) {
    if (page !== pageId) {
      if (!(await beforeSwitch())) return;
      await openPage(page, false, true);
      if (pageId !== page) return;
      await setMode("canvas");
    }
    sheetOpen = false;
    view = { ...view, x: width / 2 - (box.x + box.w / 2) * view.zoom, y: height / 2 - (box.y + box.h / 2) * view.zoom };
    scheduleView();
    canvas?.focus({ preventScroll: true });
  }
  // ── His pages along the edge ─────────────────────────────────────────────
  let edge = $state<ReturnType<typeof Edge>>();
  /** To a page that was found there; Back returns to this one. */
  async function leafTo(id: number) {
    if (!(await beforeSwitch())) return;
    location.hash = `#notes/${id}`;
    // It is there before the lines go.
    for (let waits = 0; pageId !== id && waits < 100; waits++) await new Promise((done) => setTimeout(done, 20));
  }
  async function saveFormulas() {
    busy = true;
    try { await saveLetter(className, await letterOf(className, formulas)); }
    catch (cause) { error = (cause as Error).message; }
    finally { busy = false; }
  }
  const printFormulas = async () => printLetter(await letterOf(className, formulas));

  /** What can be done with the canvas selection besides deleting it. */
  const selectionMenu = $derived<OverflowItem[]>([
    { label: "Duplicate", kbd: "Ctrl D", onselect: () => { copySelected(); paste(); } },
    { label: "Copy", kbd: "Ctrl C", onselect: copySelected },
    ...(selectedElements.some(isStroke) && !selectedElements.some((e) => e.kind === "box") ? [{ label: "Box it", onselect: () => { const { x, y, w, h } = bounds(selectedElements)!; boxUp({ x: x - 16, y: y - 16, w: w + 32, h: h + 32 }, []); } }] : []),
    ...(selectedElements.some(isStroke) ? [{ label: "Neater", onselect: () => makeNeater([...selected]) }] : []),
    ...(hand.on && selectedElements.some((e) => !e.by) ? [{ label: "Ask Rika", onselect: () => { const picked = selectedElements; selected = []; asking.picked(picked); } }] : []),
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
    // Settings turned the reading on or off.
    const rereadHand=()=>void hand.open();
    window.addEventListener("kitty:handwriting",rereadHand);
    const syncColors=()=>{
      const previous=ink,style=getComputedStyle(document.documentElement);
      // Over a cover a drawn page is plain black (themes/cover/cover.css), by day too.
      const through=document.documentElement.dataset.themeThrough,black=through==="loud";
      ink=black&&document.documentElement.dataset.scheme==="light"?CANVAS_INK:style.getPropertyValue("--ink").trim()||CANVAS_INK;
      paper=black?"#000000":style.getPropertyValue("--solid-void").trim();
      accent=style.getPropertyValue("--accent").trim();
      seeThrough=through==="";
      if(color===previous||color===CANVAS_INK)color=ink;
    };
    syncColors();window.addEventListener("kitty:theme",syncColors);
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
      window.removeEventListener("kitty:handwriting",rereadHand);
      hand.close();
      window.removeEventListener("focus",refreshReferences);
      window.removeEventListener("kitty:theme",syncColors);
      density?.removeEventListener("change", densityChanged);
      cancelAnimationFrame(frame);
      clearTimeout(settling);
      clearTimeout(untaken);
      clearTimeout(fading);
      endShow();
      for (const player of players.values()) URL.revokeObjectURL(player.src);
      scene?.stop();
      slides.stop();
      finishActiveGesture();
      clearTimeout(saveTimer);
      clearTimeout(viewTimer);
      if (dirty) keepRecovery();
      pictureIt();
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
    }
  });
  // What the address asks for: a page, a new one, or the newest; asked again once a load that was under way ends.
  $effect(() => {
    const id = open, make = fresh;
    if (!pane.active || loading) return;
    untrack(() => {
      if (id !== null) { if (id !== pageId) void openPage(id); }
      else if (meeting) { if (pageId !== -1 || begins?.key !== meeting.key) stand(meeting); }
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
  // Once a picture: the page where it changed, and over it the wet ink, which alone is drawn while the pen writes.
  let frame = 0, pageStale = true, scene: Scene<PageItem> | undefined;
  const slides = new SlideShow(requestPaint, () => (error ||= "A slide could not be drawn."));
  /** A marker's band on its way onto its line: the page shows it once it is there. */
  let pull: Pull<CanvasElement> | null = null;
  function endPull() {
    if (!pull) return;
    const { element } = pull;
    pull.clear();
    pull = null;
    repaint([element]);
  }
  /** The stroke that just joined the page, on the wet canvas until the page shows it. */
  let drying: Writing | null = null;
  /** What looks different than when it was last drawn, though it is the same; and how often all of it did. */
  let again: CanvasElement[] | undefined, turn = 0;
  function repaint(what: readonly CanvasElement[] | "all") {
    if (what === "all") turn++; else again = [...(again ?? []), ...what];
    requestPaint();
  }
  const shadeOf = (e: CanvasElement) => (e === pull?.element || e === flight?.formula.box ? 0 : (show?.shade(e) ?? Math.min(hand.shade(e), asking.shade(e))));
  function requestPaint(stale = true) {
    pageStale ||= stale;
    frame ||= requestAnimationFrame(paint);
  }
  function paint() {
    frame = 0;
    if (!pane.active || !canvas || !wetCanvas || !pageId || noteMode !== "canvas") return;
    const goesOn = show?.step?.() ?? false;
    if (glide) glideOn();
    const ratio = window.devicePixelRatio || 1, shown = onPixels(view, ratio);
    if (pull?.done) endPull();
    if (pageStale) {
      pageStale = false;
      scene ??= new Scene(canvas, requestPaint);
      slides.take(doc.slides ?? NO_SLIDES, !lightPaper(paper));
      slides.look(shown, width, height, ratio);
      scene.paint(pagePainter(show?.doc ?? doc, images, ink, paper, imageEpoch, { slides: slides.shown, shade: shadeOf, turn, age: ageOf, again, open: seeThrough }), shown, width, height, ratio);
      again = undefined;
      if (wetCanvas.width !== canvas.width || wetCanvas.height !== canvas.height) { wetCanvas.width = canvas.width; wetCanvas.height = canvas.height; }
    }
    if (drying) { drying.clear(); drying = null; }
    show?.paint?.(shown, ratio);
    live?.paint(shown, ratio);
    if (pull) pull.paint(shown, ratio);
    if (pull || goesOn || glide) requestPaint(false);
    telling?.tell({ page: pageId, view: shown, width, height, ink, paper }, show?.doc ?? doc, writtenOf(show?.doc ?? doc, replaying?.shade), live, wetCanvas.style.mixBlendMode);
  }
  /** The page on his other screen goes along from page to page, and ends with the drawing. */
  let telling: Telling | null = null;
  const drawn = $derived(pane.active && noteMode === "canvas" && (loading || !!pageId));
  $effect(() => {
    if (!wall.on || !drawn) return;
    telling = new Telling(() => requestPaint(false));
    return () => { telling?.close(); telling = null; void wall.show(false).catch(() => { /* Its window is gone already. */ }); };
  });
  $effect(() => {
    // Every change to the page is another `doc`; the wet stroke asks for pictures itself.
    void [doc, view, width, height, ink, paper, seeThrough, imageEpoch, canvas, wetCanvas, pageId, noteMode, pane.active];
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

<section class="notes-workspace" class:full aria-label="Notes workspace" bind:this={workspace}>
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
          {#if pageId > 0}{#key pageId}<NoteOutline bind:this={noteOutline} {pageId} head={pageHead} references={blockReferences} counts={citationCounts} pages={pages} {focusBlock} outline={!outlineOff && mainWidth >= 960}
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
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="canvas-stage" data-kitty-escape={show || asking.now || copying.wanted || sheetOpen || hand.asked || (hand.lit && !hand.lit.typed) ? "" : undefined} class:hovering={hover} class:quiet bind:this={stage} data-takes-files ondragover={(event) => { if (event.dataTransfer?.types.includes("Files")) { event.preventDefault(); event.stopPropagation(); } }}
            ondrop={(event) => { const file = event.dataTransfer?.files[0]; if (!file) return; event.preventDefault(); event.stopPropagation(); void addFile(file); }} onpointerdowncapture={event=>{if(event.pointerType==="touch")onedge?.();}}>
            <canvas
              bind:this={canvas}
              data-ink
              aria-label="Infinite drawing canvas. Write with a pressure-sensitive pen. Two-finger horizontal swipe turns to the notebook's next or previous page. In fullscreen, pen double-tap the middle of the far left or right edge to turn the page; that narrow edge is reserved. Use drawing tools or the accessible text outline for notes."
              tabindex="0"
              onblur={() => {
                space = false;
                quiet = false;
              }}
              onpointerdown={(e) => { pen.note(e); buttons.hear(e); }}
              onpointermove={(e) => { pen.note(e); buttons.hear(e); }}
              onpointerup={(e) => buttons.hear(e)}
              onpointercancel={(e) => {
                pen.note(e);
                consumedPointers.delete(e.pointerId);
                // A finger called off was a palm; what a pen wrote until then stays.
                if (pointers.has(e.pointerId)) { if (live && e.pointerType === "pen") finishPointer(e.pointerId); else cancelGesture(); }
                if (e.pointerType === "pen") buttons.gone();
              }}
              onlostpointercapture={(e) => {
                consumedPointers.delete(e.pointerId);
                if (gesture?.pointer === e.pointerId && pointers.has(e.pointerId)) { if (live && e.pointerType === "pen") finishPointer(e.pointerId); else cancelGesture(); }
              }}
              onpointerleave={(e) => { pen.note(e); if (e.pointerType === "pen") buttons.gone(); hover = null; hand.point(null); }}
              onwheel={wheel}
              oncontextmenu={contextDeleteDrawing}
            ></canvas>
            <canvas class="wet" bind:this={wetCanvas} aria-hidden="true"></canvas>
            <PenButtons {buttons} {tool} color={color === ink ? PLAIN : color} {paper} />
            {#if picked || overlay.length}
              <svg class="marks" aria-hidden="true">
                {#if picked}
                  <rect x={picked.x * view.zoom + view.x - 4} y={picked.y * view.zoom + view.y - 4} width={picked.w * view.zoom + 8} height={picked.h * view.zoom + 8} />
                  <circle cx={(picked.x + picked.w) * view.zoom + view.x + 4} cy={(picked.y + picked.h) * view.zoom + view.y + 4} r="5" />
                {/if}
                {#if overlay.length}<polyline points={overlay.map((p) => `${(p[0] * view.zoom + view.x).toFixed(1)},${(p[1] * view.zoom + view.y).toFixed(1)}`).join(" ")} />{/if}
              </svg>
            {/if}
            <input bind:this={slidesFile} type="file" hidden aria-label="Slides" accept="application/pdf" onchange={takeFile} />
            {#if ruler}<RulerEdge bind:ruler />{/if}
            {#if hover}<div class="ink-cursor" class:nib={!hover.eraser} aria-hidden="true" style:transform={`translate(${hover.x}px, ${hover.y}px)`}
              style:width={`${Math.max(3, hover.size)}px`} style:height={`${Math.max(3, hover.size)}px`} style:--nib={inkColor({ kind: tool, color }, paper)}></div>{/if}
            {#if noteMode === "canvas"}
              <FormulaSheet bind:this={formulaSheet} bind:open={sheetOpen} name={className} {formulas} {paper} landing={flight?.formula.box.id} removed={taken} onpick={(one) => void goTo(one)} onremove={(one, index) => void takeOff(one, index)} onundo={() => void putBack()}
                onprint={() => void printFormulas()} onsave={() => void saveFormulas()} onleave={() => canvas?.focus({ preventScroll: true })} />
            {/if}
            {#if (hand.on || asking.now) && noteMode === "canvas"}<div class="read" style:--read={LAVENDER}><HandLayer {hand} {view} {height} quiet={!!show} /><AskLayer {asking} {view} {height} light={lightPaper(paper)} />
              {#if copying.wanted}<CleanCopy {copying} {view} {width} {height} {ink} {paper} {images} epoch={imageEpoch} />{/if}</div>{/if}
            {#if begins && noteMode === "canvas"}<Beside meeting={begins} begun={begun || !!doc.elements.length} slides={!!doc.slides?.length} {width} onopen={(id) => { cancelGesture(); location.hash = `#notes/${id}`; }} />{/if}
            {#if noteMode === "canvas"}<Edge bind:this={edge} {stage} page={pageId} active={pane.active && !!pageId && !loading && !show && !selected.length} {width} {height} onopen={leafTo} onleave={(byKey) => { quiet = !byKey; canvas?.focus({ preventScroll: true }); }} />{/if}
            {#if flight}{#key flight}<BoxFlight lines={flight.lines} colour={flight.colour} box={flight.formula.box} elements={flight.formula.elements} at={flight.formula.at} view={flight.view} {paper}
              open={() => (sheetOpen = true)} land={() => formulaSheet?.placeOf(flight!.formula.box.id)} onend={endFlight} />{/key}{/if}
            {#if show instanceof Neatening}<NeatHandle bind:this={neatHandle} much={show.much} onpull={(much) => neatening!.pull(much)} onhold={(held) => neatening!.hold(held)} onend={() => { endShow(); canvas?.focus({ preventScroll: true }); }} />{/if}
            {#if listening}<Foot bind:this={foot} label="Sound" on at={listening.now / listening.sound.long} bars={barsOf(listening.sound)} light={lightPaper(paper)} text={talkClock(listening.now / 1000)}
              onseek={(at) => listening?.seek(at)} onhold={(held) => listening?.hold(held)} onkey={footKey} />
            {:else if hearing.page !== null}<Foot label="Recording" on live at={1} bars={hearing.bars} light={lightPaper(paper)} text="" onseek={() => {}} onkey={() => {}} />
            {:else if stays?.bars}<Foot label="Sound" on={!stays.going} live at={1} bars={stays.bars} light={lightPaper(paper)} text="" onseek={() => {}} onkey={() => {}} />
            {:else if replaying || stays}<Foot bind:this={foot} label="Time" on={!stays?.going} at={replaying ? replaying.now / Math.max(1, replaying.plan.total) : 1} light={lightPaper(paper)} text={replaying?.playing ? "Playing" : "Paused"}
              onseek={(at) => { if (!replaying) playBack(); replaying?.seek(at); }} onhold={(held) => replaying?.hold(held)} onkey={footKey} />{/if}
            <div class="zoom-stack" role="group" aria-label="Zoom">
              <button class="icon-button" aria-label="Zoom in" aria-keyshortcuts="+" title="Zoom in · +" onclick={() => zoomBy(1.25)}><Icon name="plus" size={15}/></button>
              <button class="icon-button" aria-label="Zoom out" aria-keyshortcuts="-" title="Zoom out · −" onclick={() => zoomBy(0.8)}><Icon name="minus" size={15}/></button>
              <button class="icon-button zoom-level" aria-label={`Reset zoom, now ${Math.round(view.zoom * 100)}%`} aria-keyshortcuts="0" title="Reset zoom · 0" onclick={resetZoom}>{Math.round(view.zoom * 100)}%</button>
              <button class="icon-button" aria-label="Fit to content" aria-keyshortcuts="Shift+1" title="Fit to content · Shift 1" onclick={fitContent}><Icon name="zoom-fit" size={15}/></button>
              <FullscreenButton />
            </div>
            <CanvasPill label="Drawing tools" id={`${pane.id}-drawing-tools`} storageKey="kitty.notes.canvas-tools" moreLabel="More canvas tools" menuLabel="Canvas options" stageHeight={height}>
              {#each pillTools as item (item.id)}
                {#if item.id === "pen"}<NibMenu label={item.label} key={item.key} active={tool === "pen"} onchoose={() => chooseTool("pen")} />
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
              <button class="pill-btn" aria-label={`Stroke size ${lineWidth}`} title="Stroke size" onclick={() => chosen.resize(sized, strokeSizes.find(size => size > lineWidth) ?? strokeSizes[0])}><span class="stroke-dot" style:width={`${Math.min(lineWidth, 14) + 2}px`} style:height={`${Math.min(lineWidth, 14) + 2}px`}></span></button>
              <button class="pill-btn" aria-label="Pen only" aria-pressed={penOnly} title="Pen only: fingers pan and zoom" onclick={() => void setPreferences({ ui: { notes: { pen_only: !penOnly } } })}><Icon name="pen-only" size={17}/></button>
              <button class="pill-btn record" bind:this={recordDot} aria-label="Record" aria-pressed={hearing.page !== null} title={hearing.page !== null ? "Stop recording" : "Record what is said"} disabled={hearing.starting} onclick={record}><span></span></button>
              <span class="pill-rule" aria-hidden="true"></span>
              <button class="pill-btn" aria-label="Undo" aria-keyshortcuts="Control+Z" title="Undo · Ctrl Z" disabled={!undoStack.length} onclick={() => applyUndo()}><Icon name="undo" size={16}/></button>
              <button class="pill-btn" aria-label="Redo" aria-keyshortcuts="Control+Y" title="Redo · Ctrl Y" disabled={!redoStack.length} onclick={() => applyUndo(true)}><Icon name="redo" size={16}/></button>
              {#snippet more(close)}
                <div class="pill-menu-tools">
                  {#each moreTools as item (item.id)}
                    <button aria-label={item.label} aria-keyshortcuts={item.key} aria-pressed={tool === item.id} title={`${item.label} · ${item.key}`} onclick={() => { chooseTool(item.id); close(); }}><Icon name={`tool-${item.id}`} size={16}/>{item.label}</button>
                  {/each}
                  <button aria-label="Pages" aria-keyshortcuts="G" title="Pages · G" onclick={() => { close(); edge?.toggle(); }}><Icon name="notes" size={16}/>Pages</button>
                  <button aria-label="Ruler" aria-keyshortcuts="U" aria-pressed={!!ruler} title="Ruler · U" onclick={() => { toggleRuler(); close(); }}><Icon name="tool-ruler" size={16}/>Ruler</button>
                </div>
                {#if ["sticky","rect","ellipse"].includes(tool)}
                  <span class="eyebrow">Fill</span>
                  <CanvasColorMenu label="Fill" placement="inline" bind:value={fillColor}/>
                {/if}
                <hr />
                <label class="pill-range">{tool === "eraser" ? "Eraser" : "Stroke"}<span><input type="range" min="1" max="60" aria-label={tool === "eraser" ? "Eraser radius" : "Stroke width"} bind:value={() => lineWidth, (size) => chosen.resize(sized, size)}/><output>{lineWidth}</output></span></label>
                <label class="pill-range">Text size<span><input type="number" min="8" max="120" bind:value={fontSize}/></span></label>
                <div class="pill-range">Paper<Select label="Paper" kind="list" options={papers} placeholder="Slides"
                  bind:value={() => (doc.slides?.length ? "" : paperPattern(doc)), (next: string) => { if (next === "slides") close(); choosePaper(next); }} /></div>
                {#if middle >= 0}<label class="pill-range">Slide {middle + 1} in its own colours<input type="checkbox" checked={!!doc.slides?.[middle].own} onchange={turnSlide}/></label>{/if}
                <label class="pill-range">Snap to grid<input type="checkbox" checked={doc.snap} onchange={(e) => commit({ ...doc, snap: e.currentTarget.checked })}/></label>
                <hr />
                <label class="pill-menu-item file-button">Add image…<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onchange={(event) => { close(); takeFile(event); }} /></label>
                {#if copied}<button class="pill-menu-item" onclick={() => { close(); paste(); }}>Paste</button>{/if}
                <button class="pill-menu-item" onclick={() => { close(); layersOpen = true; }}>Layers…</button>
                <button class="pill-menu-item" aria-pressed={outline} onclick={() => { close(); outline = !outline; }}>Text outline</button>
                {#if wall.there || wall.on}<button class="pill-menu-item" aria-pressed={wall.on} onclick={() => { close(); wall.show(!wall.on).catch((cause: Error) => { error = cause.message; }); }}>Show on the other screen</button>{/if}
                {#if doc.elements.some(isStroke)}
                  <hr />
                  <button class="pill-menu-item" onclick={() => { close(); makeNeater(null); }}>Neater</button>
                  <button class="pill-menu-item" onclick={() => { close(); playBack(); }}>Play it back</button>
                  {#if hand.on && !doc.slides?.length}<button class="pill-menu-item" aria-pressed={copying.wanted} onclick={() => { close(); if (copying.wanted) copying.end(); else { endShow(); selected = []; copying.start(); } }}>Clean copy</button>{/if}
                  {#if copying.shown}<button class="pill-menu-item" disabled={busy} onclick={() => { close(); void copyPDF(); }}>Clean copy as PDF</button>{/if}
                  {#if sounds.length}<button class="pill-menu-item" onclick={() => { close(); void listen(sounds[0], 0, true); }}>Listen</button>{/if}
                {/if}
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
  .canvas-stage { container: stage / inline-size; position: relative; isolation: isolate; flex: 1; min-width: 0; min-height: 0; overflow: hidden; background: var(--solid-void); }
  .canvas-stage > :global(canvas) { position: absolute; inset: 0; display: block; width: 100%; height: 100%; touch-action: none; cursor: crosshair; outline-offset: -3px; }
  .canvas-stage.hovering > :global(canvas) { cursor: none; }
  .canvas-stage.quiet > :global(canvas) { outline: none; }
  .canvas-stage :is(.wet, .marks) { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .read { display: contents; }
  .marks { fill: none; stroke: var(--accent); }
  .marks rect { stroke-width: 1.5; }
  /* The resize handle: an accent dot ringed in the paper's colour. */
  .marks circle { fill: var(--accent); stroke: var(--solid-void); stroke-width: 1.5; }
  .marks polyline { stroke-dasharray: 5 4; }
  /* What the pen comes down with: the nib in its ink, or a ring the size of the eraser. */
  .ink-cursor { position: absolute; top: 0; left: 0; translate: -50% -50%; border: 1px solid color-mix(in srgb, var(--ink) 75%, transparent); border-radius: 50%; pointer-events: none; }
  .ink-cursor.nib { border: 0; background: var(--nib); }
  /* The microphone: a ring, and a red dot for as long as it runs. */
  .record span { width: 9px; height: 9px; border: 1.5px solid currentColor; border-radius: 50%; }
  .canvas-stage .pill-btn.record[aria-pressed="true"] { background: none; color: var(--error); }
  .record[aria-pressed="true"] span { background: currentColor; }
  .stroke-dot { display: block; border-radius: 50%; background: currentColor; }
  .file-button { position: relative; overflow: hidden; }
  .file-button input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
  :global(.pill-menu) hr { width: calc(100% - 16px); margin: 2px 8px; border: 0; border-top: 1px solid var(--hairline); }
  .pill-range :global(.select-trigger) { min-width: 110px; }
  .zoom-stack, .selection-actions, .canvas-side { position: absolute; z-index: 3; border: 1px solid var(--hairline); border-radius: min(10px, var(--r-panel)); background: var(--solid-panel); }
  .zoom-stack { top: 12px; right: 12px; display: grid; gap: 1px; padding: 4px; }
  .zoom-stack :global(.icon-button) { width: 38px; }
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

  /* Full screen: the page's strip (notes/EdgeStrip.svelte) slides over the top, and what stands there steps out of its way. */
  .full .notices { position: absolute; top: 56px; left: 50%; z-index: 9; width: min(560px, calc(100% - 24px)); translate: -50% 0; background: var(--solid-panel); }
  .full :is(.zoom-stack, .selection-actions) { top: 20px; transform: translateY(var(--strip, 0)); transition: transform var(--motion-ms, 160ms) var(--motion-ease, ease-out); }

  .check { display: flex; align-items: center; gap: 8px; }
  .drawer-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .drawer-row > input { flex: 1; min-width: 0; }
  .layer-row { display: flex; align-items: center; gap: 10px; min-height: 46px; border-bottom: 1px solid var(--hairline); }
  .layer-row > input:not([type="radio"]) { flex: 1; min-width: 0; }

  @media (max-width: 760px) {
    :global(:root body) .page-title .title-input { font-size: 28px; }
  }
</style>
