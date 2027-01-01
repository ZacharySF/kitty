<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { api } from "../api";
  import { pageQuery, BLOCK_DRAG_TYPE } from "../BlockEditor.svelte";
  import BlockTrash from "../BlockTrash.svelte";
  import EmptyState from "../EmptyState.svelte";
  import { FoldedList } from "../foldedList.svelte";
  import Icon from "../Icon.svelte";
  import { onBlockChange, transact } from "../live";
  import Loader from "../Loader.svelte";
  import NotebookDialog from "../NotebookDialog.svelte";
  import PageActions from "../PageActions.svelte";
  import { titleOf as titleOfMeeting, type Meeting } from "../classes/meeting";
  import { standing } from "../classes/page.svelte";
  import { focusContext, FULLSCREEN_ATTRIBUTE, PANEL_FULLSCREEN_EVENT } from "../panelFullscreen";
  import type { SearchResult } from "../searchHits";
  import FullscreenButton from "../ui/FullscreenButton.svelte";
  import OverflowMenu, { type OverflowItem } from "../ui/OverflowMenu.svelte";
  import { noteLink, type NoteId } from "../workspace";
  import { usePageList, usePageMenu, useWorkspaceContext, type PageHeadParts } from "../workspaceContext.svelte";
  import EdgeStrip from "./EdgeStrip.svelte";
  import ImportDrawer from "./ImportDrawer.svelte";
  import KindHead from "./KindHead.svelte";
  import NotesList from "./NotesList.svelte";
  import PlacePicker from "./PlacePicker.svelte";
  import { BLOCK_ROOTS, dayOf, inFilter, isNoteKind, itemKey, matches, shownTitle, type KindPage, type NoteFilter, type NoteItem, type NoteKind } from "./place";
  import StorageDrawer from "./StorageDrawer.svelte";
  import { Written } from "./written.svelte";

  /**
   * Notes: one list of everything written, and what is open beside it. App says what to show (`view` and `open`, the
   * address); this place shows it once what was open is saved, and tells App whenever something else shows.
   */
  let { view, open, revision = 0, demo = false, onitem }: {
    view: NoteKind;
    open: NoteId | null;
    revision?: number;
    demo?: boolean;
    onitem: (view: NoteKind, id: number | "class" | null, title: string) => void;
  } = $props();

  const LAST = "kitty.notes.last";
  const pane = useWorkspaceContext();
  const written = new Written();
  /** The page's own controls and menu (KindHead); drawn beside this place's. */
  const head = $state<PageHeadParts>({ tabs: null, list: null, menu: [], actions: null });
  /** `meeting`: the page of a class that nothing is on yet. */
  type Shown = { kind: NoteKind; open: number | null; fresh: boolean; meeting?: Meeting };
  let shown = $state.raw<Shown | null>(null);
  let page = $state<(KindPage & { isCanvas?: () => boolean; dropBlocks?: (page: number, ids: string[]) => void }) | undefined>();
  let error = $state("");

  // ── Moving from one thing to another ──────────────────────────────────────
  function lastOpen(): Shown | null {
    try {
      const [kind, id] = (localStorage.getItem(LAST) ?? "").split("/");
      if (isNoteKind(kind) && Number(id) > 0) return { kind, open: Number(id), fresh: false };
    } catch { /* The newest one, then. */ }
    return null;
  }
  const holds = (at: { kind: NoteKind; id: number }) => written.items.some((item) => itemKey(item) === itemKey(at));
  /** Notes by itself shows what was open last; a kind by itself, its newest. */
  function resolve(kind: NoteKind, id: NoteId | null): Shown | null {
    if (id === "class") {
      if (standing.meeting) return { kind, open: null, fresh: false, meeting: standing.meeting };
      id = null;
    }
    if (id !== null || kind !== "notes") return { kind, open: id === "new" ? null : id, fresh: id === "new" };
    const last = lastOpen(), newest = written.items[0];
    if (last?.open && holds({ kind: last.kind, id: last.open })) return last;
    return newest ? { kind: newest.kind, open: newest.id, fresh: false } : null;
  }
  let moving = false;
  /** What App was last told, which comes back as the address. */
  let told = "";
  /** It has gone from the screen: what was still on its way then opens nowhere, and the address is another page's. */
  let left = false;
  /** What was asked for last; it is where a move under way ends. */
  let wanted: Shown | null = null;
  async function go(next: Shown) {
    wanted = next;
    // The address goes on naming what is on screen until the question is answered.
    if (moving) { if (stuck && shown) tell(shown); return; }
    moving = true;
    try {
      while (wanted) {
        const to: Shown = wanted;
        if (shown && !to.fresh && shown.kind === to.kind && shown.open === to.open && shown.meeting?.key === to.meeting?.key) { wanted = null; tell(to); return; }
        if (!(await leave())) { wanted = null; if (shown) tell(shown); return; }
        if (wanted !== to) continue;
        wanted = null;
        if (to.fresh && page && shown?.kind === to.kind) await page.create();
        else put(to);
      }
    } finally { moving = false; }
  }
  /** Puts it on screen. The page of a kind stays for the next one of its kind; another kind brings its own. */
  function put(next: Shown | null) {
    if (shown?.kind !== next?.kind) page = undefined;
    shown = next;
    if (next) tell(next); else report("notes", null);
  }
  const tell = ({ kind, open, meeting }: Shown) => (meeting ? report(kind, "class", titleOfMeeting(meeting)) : report(kind, open));
  /** Answers the question that stands while something could not be saved. */
  let stuck = $state.raw<((choice: "again" | "discard" | "stay") => void) | null>(null);
  /** Saves what is on screen before it goes. What cannot be saved stays, and is asked about once. */
  async function leave(): Promise<boolean> {
    while (page && !(await within(page.flush()))) {
      if (!page.hasUnsavedChanges()) return false;
      if (shown) tell(shown);
      const choice = await new Promise<"again" | "discard" | "stay">((answer) => (stuck = answer));
      stuck = null;
      if (choice === "stay") return false;
      if (choice === "discard") { await page.discard(); return true; }
    }
    return true;
  }
  /** Blocks wait for the server without end when it is gone; the question comes all the same. */
  const within = (saved: Promise<boolean>) => Promise.race([saved, new Promise<boolean>((late) => setTimeout(() => late(false), 6000))]);
  // Saved after all, while the question stood: nothing is left to ask.
  $effect(() => { if (stuck && !page?.hasUnsavedChanges()) stuck("stay"); });
  const titleOf = (kind: NoteKind, id: number | "class" | null) => written.items.find((item) => item.kind === kind && item.id === id)?.title ?? "";
  function report(kind: NoteKind, id: number | "class" | null, title = titleOf(kind, id)) {
    if (left) return;
    told = `${kind}/${id}`;
    if (typeof id === "number") try { localStorage.setItem(LAST, `${kind}/${id}`); } catch { /* Opens the newest next time. */ }
    onitem(kind, id, shownTitle(title));
  }
  function opened(kind: NoteKind, id: number | null, title: string) {
    if (shown?.kind !== kind) return;
    if (shown.open !== id || shown.fresh) shown = { kind, open: id, fresh: false };
    report(kind, id, title);
  }
  $effect(() => {
    const kind = view, id = open;
    if (!written.ready) return;
    untrack(() => {
      if (told === `${kind}/${id}`) return;
      told = "";
      // Back on what still shows: a move under way is called off.
      if (shown && shown.kind === kind && shown.open === id && !shown.meeting) { wanted = null; return; }
      if (id === null && kind !== "notes") filter = kind;
      const next = resolve(kind, id);
      if (next) void go(next);
    });
  });
  // A title changed elsewhere (another window, another device) names the tab too.
  const currentTitle = $derived(shown ? titleOf(shown.kind, shown.open) : "");
  $effect(() => { const title = currentTitle; if (title) untrack(() => { if (shown?.open && !moving) report(shown.kind, shown.open, title); }); });

  // ── The list ──────────────────────────────────────────────────────────────
  let filter = $state<NoteFilter>("all"), query = $state("");
  /** What the search index finds in the text of things, beyond the start of it a row holds. */
  let found = $state.raw<Set<string>>(new Set());
  /** Of those, the ones the lists do not hold. */
  let beyond = $state.raw<NoteItem[]>([]);
  $effect(() => {
    const wanted = query.trim();
    found = new Set();
    beyond = [];
    if (wanted.length < 2) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const { hits } = await api<SearchResult>(`/search?q=${encodeURIComponent(wanted)}&limit=200&kinds=note_page,quick_note,sheet,document`);
        if (live) found = new Set(hits.map((hit) => `${hit.view}/${hit.id}`));
        const missing = await written.missing(wanted, hits.map((hit) => ({ view: hit.view, id: Number(hit.id) })));
        if (live) beyond = missing;
      } catch { /* The rows still match by title. */ }
    }, 180);
    return () => { live = false; clearTimeout(timer); };
  });
  /** What is on its way to Trash: gone from the list at once. */
  let leaving = $state.raw<Set<string>>(new Set());
  const all = $derived((beyond.length ? [...written.items, ...beyond.filter((item) => !holds(item))] : written.items).filter((item) => !leaving.has(itemKey(item))));
  const items = $derived(all.filter((item) => inFilter(item, filter) && (!query.trim() || matches(item, query.trim()) || found.has(itemKey(item)))));
  const current = $derived(shown?.open ? `${shown.kind}/${shown.open}` : "");
  const openItem = $derived(all.find((item) => itemKey(item) === current));

  const phone = new MediaQuery("(max-width: 760px)");
  const list = new FoldedList("kitty.notes.list");
  let onPhone = $state(false);
  // A phone starts at the list, unless the address names one thing.
  untrack(() => { onPhone = open !== null; });
  /** Whether a phone shows the list, and with it nothing of what is open behind it. */
  const listOnly = $derived(phone.current && !onPhone);
  const listHidden = $derived(phone.current ? onPhone : list.folded);
  usePageList(() => phone.current ? null : { label: "notes", folded: list.folded, open: shown ? openItem?.title || "Untitled" : "", toggle: list.toggle });
  function choose(item: NoteItem, newTab = false) {
    if (newTab) return pane.openTab({ view: item.kind, id: item.id });
    onPhone = true;
    if (itemKey(item) === current) return;
    location.hash = `#${itemKey(item)}`;
  }
  async function make(kind: NoteKind) {
    onPhone = true;
    query = "";
    await go({ kind, open: null, fresh: true });
  }
  async function today() {
    try {
      const { id } = await api<{ id: number }>("/notes/daily", { date: dayOf(new Date()) });
      await written.load("notes");
      onPhone = true;
      await go({ kind: "notes", open: id, fresh: false });
    } catch (cause) { error = (cause as Error).message; }
  }

  // ── What can be done with one of them ─────────────────────────────────────
  let naming = $state.raw<{ kind: "folder" | "notebook"; id: number } | null>(null);
  let filing = $state.raw<NoteItem | null>(null);
  let trash = $state(false), importing = $state(false), storage = $state(false);
  /** Does it and reads the list again; false when it failed, which the banner says. */
  async function act(kind: NoteKind, action: () => Promise<unknown>): Promise<boolean> {
    error = "";
    try { await action(); } catch (cause) { error = (cause as Error).message; }
    await written.load(kind);
    return !error;
  }
  function favour(item: NoteItem) {
    const on = !item.favourite;
    return act(item.kind, async () => {
      if (item.kind === "notes") return api(`/notes/pages/${item.id}/organize`, { favorite: on });
      if (itemKey(item) === current) await page?.flush();
      await written.load("quick-notes");
      const now = written.items.find((one) => itemKey(one) === itemKey(item));
      return api("/quick-notes/save", { id: item.id, revision: now?.revision ?? item.revision, pinned: on });
    });
  }
  /** Files a page in another notebook: a property of its page block, like every other change to it. */
  const move = (item: NoteItem, notebook: number) => act("notes", async () => {
    const state = await api<{ page_id: string }>(`/blocks/page?${pageQuery({ type: "page", number: item.id })}`);
    const reply = await transact({ txn_id: crypto.randomUUID(), ops: [{ op: "set", id: state.page_id, props: { notebook_id: notebook } }], base: {} });
    if (reply.type !== "ack") throw new Error(reply.error);
  });
  /** To Trash, one or many of any kind, as one change: unasked, with Undo for all of them. */
  async function remove(gone: NoteItem[]) {
    if (!gone.length) return;
    const keys = new Set(gone.map(itemKey)), stays = (one: NoteItem) => !keys.has(itemKey(one));
    const wasOpen = keys.has(current) ? openItem ?? null : null;
    // Its last words are saved first, so Trash holds all of it.
    if (wasOpen && (stuck || !(await leave()))) return;
    const at = items.findIndex((one) => itemKey(one) === current);
    const next = items.slice(at + 1).find(stays) ?? items.slice(0, Math.max(at, 0)).reverse().find(stays) ?? written.items.find(stays);
    error = "";
    leaving = keys;
    try {
      const { items: trashed } = await api<Trashed>("/notes/trash", { items: gone.map(({ kind, id }) => ({ kind: BLOCK_ROOTS[kind], id })) });
      offerUndo({ gone, trashed, wasOpen });
      if (wasOpen && itemKey(wasOpen) === current) {
        put(next ? { kind: next.kind, open: next.id, fresh: false } : null);
        onPhone = false;
      }
    } catch (cause) { error = (cause as Error).message; }
    await reload(gone);
    leaving = new Set();
  }
  const reload = (changed: NoteItem[]) => Promise.all([...new Set(changed.map((one) => one.kind))].map((kind) => written.load(kind)));
  type Trashed = { items: { kind: string; id: number }[] };
  /** What was deleted last, while it can still be brought back with one press; `trashed` is what Trash calls it. */
  type Deleted = { gone: NoteItem[]; trashed: Trashed["items"]; wasOpen: NoteItem | null };
  let deleted = $state.raw<Deleted | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | undefined;
  function offerUndo(last: Deleted) {
    deleted = last;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => (deleted = null), 10_000);
  }
  async function undo() {
    const last = deleted;
    if (!last) return;
    clearTimeout(undoTimer);
    deleted = null;
    error = "";
    try {
      const { items: back } = await api<Trashed>("/notes/trash/restore", { items: last.trashed });
      await reload(last.gone);
      if (last.wasOpen) choose({ ...last.wasOpen, id: back[last.gone.indexOf(last.wasOpen)].id });
    } catch (cause) { error = (cause as Error).message; }
  }
  /** Ctrl Z right after a delete, unless the focus is in what is open, which has an undo of its own. */
  function undoKey(event: KeyboardEvent) {
    if (!deleted || !pane.active || event.defaultPrevented || event.shiftKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
    if (focusContext(event.target) !== "other" || stage?.contains(event.target as Node)) return;
    event.preventDefault();
    void undo();
  }
  const actions = (item: NoteItem): OverflowItem[] => [
    { label: "Open in new tab", onselect: () => choose(item, true) },
    ...(item.favourite === null ? [] : [{ label: item.favourite ? "Remove from favourites" : "Add to favourites", onselect: () => void favour(item) }]),
    ...(item.kind === "notes" ? [{ label: "Move to notebook…", onselect: () => (filing = item) }] : []),
    { separator: true },
    { label: "Delete", danger: true, onselect: () => void remove([item]) },
  ];
  usePageMenu(() => listOnly ? [] : [
    ...head.menu,
    ...(head.menu.length && openItem ? [{ separator: true as const }] : []),
    ...(openItem ? actions(openItem) : []),
  ]);
  const makes: OverflowItem[] = [
    { label: "Page", icon: "notes", kbd: "Ctrl N", onselect: () => void make("notes") },
    { label: "Quick note", icon: "quick-notes", kbd: "Ctrl Shift N", onselect: () => void make("quick-notes") },
    { label: "Sheet", icon: "sheets", onselect: () => void make("sheets") },
    { label: "Map", icon: "schema", onselect: () => void make("schema") },
    { label: "Document", icon: "documents", onselect: () => void make("documents") },
    { separator: true },
    { label: "Today’s page", icon: "calendar", onselect: () => void today() },
    { label: "Import…", icon: "download", onselect: () => (importing = true) },
  ];
  /** Where a new page goes: the notebook the list shows, else the open page's. */
  const notebook = $derived(typeof filter === "object" ? filter.notebook : openItem?.notebook ?? written.notebooks[0]?.id ?? 0);
  function dropped(target: number, event: DragEvent) {
    const raw = event.dataTransfer?.getData(BLOCK_DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    try { page?.dropBlocks?.(target, (JSON.parse(raw) as { ids: string[] }).ids); } catch { /* Not blocks of a page. */ }
  }

  export const hasUnsavedChanges = () => page?.hasUnsavedChanges() ?? false;
  /** Ctrl T in full screen: another one of its kind, there. False when it is not in full screen. */
  export async function makeInFull(): Promise<boolean> {
    if (!full || !shown) return false;
    await make(shown.kind);
    return true;
  }

  // ── Full screen: what is open, alone ──────────────────────────────────────
  let stage = $state<HTMLElement>(), full = $state(false), edge = $state<ReturnType<typeof EdgeStrip>>();
  /** A canvas has the full screen button in its own corner. */
  const canvas = $derived(page?.isCanvas?.() ?? false);
  /** What its strip steps to: the pages of its notebook in library order, or all of its kind. */
  const beside = $derived(!full || !shown ? [] : shown.kind !== "notes" ? all.filter((item) => item.kind === shown!.kind)
    : written.lists.pages.filter((one) => one.notebook_id === openItem?.notebook).map((one) => ({ kind: "notes" as const, id: one.id, title: shownTitle(one.title) })));

  $effect(() => { if (pane.active) { void revision; untrack(() => void written.loadAll()); } });
  onMount(() => {
    const day = setInterval(() => { if (dayOf(new Date()) !== dayOf(written.now)) written.now = new Date(); }, 60_000);
    const stop = written.follow(onBlockChange);
    const screen = () => (full = stage?.hasAttribute(FULLSCREEN_ATTRIBUTE) ?? false);
    window.addEventListener(PANEL_FULLSCREEN_EVENT, screen);
    return () => { left = true; clearInterval(day); clearTimeout(undoTimer); stop(); window.removeEventListener(PANEL_FULLSCREEN_EVENT, screen); };
  });
  const changed = (kind: NoteKind) => () => void written.load(kind);
  const given = (at: Shown) => ({ open: at.open, fresh: at.fresh, onopened: (id: number | null, title: string) => opened(at.kind, id, title), onchanged: changed(at.kind) });
</script>

<!-- A link on a phone shows what it names, even what was open behind the list. -->
<svelte:window onhashchange={() => { if (pane.active && noteLink(location.hash.slice(1))?.id) onPhone = true; }} onkeydown={undoKey} />
{#snippet problem()}
  {#if error || written.error}<p class="error-banner" role="alert"><span>{error || written.error}</span><button type="button" class="icon-button" aria-label="Dismiss" onclick={() => { error = ""; written.dismiss(); }}><Icon name="close" size={13} /></button></p>{/if}
{/snippet}
{#snippet pending()}<Loader kind="view" label="" />{/snippet}

<PageActions>
  <OverflowMenu items={makes} label="New">
    {#snippet trigger(button)}<button type="button" class="button primary" {...button}><Icon name="plus" size={15} />New</button>{/snippet}
  </OverflowMenu>
  {#if head.actions && !listOnly}{@render head.actions()}{/if}
  {#if shown && !listOnly && !canvas}<FullscreenButton size={16} />{/if}
</PageActions>

<div class="place" class:folded={list.folded && !phone.current} data-fills-window>
  <aside hidden={listHidden}>
    {#if listOnly}{@render problem()}{/if}
    <NotesList {items} {current} visible={!listHidden} bind:filter bind:query notebooks={written.notebooks} folders={written.folders} now={written.now} ready={written.ready && !written.error} {actions}
      onopen={choose} ondelete={remove} ontoday={() => void today()} onname={(kind, id) => (naming = { kind, id })} ontrash={() => (trash = true)} onstorage={() => (storage = true)} onblocks={dropped} />
  </aside>
  <div class="open" hidden={listOnly} data-kitty-panel="page" tabindex="-1" bind:this={stage}>
    {#if full && shown}
      {@const at = shown}
      <EdgeStrip bind:this={edge} host={stage}>
        <nav class="beside" aria-label={at.kind === "notes" ? "Pages in this notebook" : "More of its kind"}>
          {#each beside as one (one.id)}<button type="button" class="choice" aria-current={one.id === at.open ? "page" : undefined} onclick={() => void go({ kind: one.kind, open: one.id, fresh: false })}>{one.title || "Untitled"}</button>{/each}
        </nav>
        <button type="button" class="icon-button" aria-label="New" title="New · Ctrl T" onclick={() => void make(at.kind)}><Icon name="plus" size={15} /></button>
        {#if head.actions}{@render head.actions()}{/if}
        {#if head.menu.length}<OverflowMenu items={head.menu} label="More" />{/if}
      </EdgeStrip>
      {#if !canvas}<div class="leave"><FullscreenButton /></div>{/if}
    {/if}
    {#if phone.current && !full}<button type="button" class="back text-button" onclick={() => (onPhone = false)}><Icon name="chevron-right" size={16} />All notes</button>{/if}
    {#if stuck}
      <div class="error-banner" role="alert"><span>{openItem?.title ? `“${openItem.title}”` : "This"} could not be saved</span>
        <button type="button" class="button" onclick={() => stuck?.("again")}>Try again</button><button type="button" class="button" onclick={() => stuck?.("discard")}>Discard</button></div>
    {/if}
    {@render problem()}
    <div class="kind">
      {#if shown}
        {@const at = shown}
        <KindHead {head}>
          {#if at.kind === "notes"}
            {#await import("../Notes.svelte")}{@render pending()}{:then { default: Notes }}
              <Notes bind:this={page} {...given(at)} meeting={at.meeting ?? null} {revision} {demo} {full} onedge={() => edge?.reveal()} {notebook} pages={written.lists.pages} notebooks={written.notebooks} allowAi={written.preferences.allow_ai} />
            {/await}
          {:else if at.kind === "quick-notes"}
            {#await import("./QuickNotePage.svelte")}{@render pending()}{:then { default: QuickNotePage }}
              <QuickNotePage bind:this={page} {...given(at)} onpage={(id) => { void written.loadAll(); void go({ kind: "notes", open: id, fresh: false }); }} />
            {/await}
          {:else if at.kind === "sheets"}
            {#await import("../Sheets.svelte")}{@render pending()}{:then { default: Sheets }}
              <Sheets bind:this={page} {...given(at)} />
            {/await}
          {:else if at.kind === "schema"}
            {#await import("../SchemaMaps.svelte")}{@render pending()}{:then { default: SchemaMaps }}
              <SchemaMaps bind:this={page} {...given(at)} {revision} {demo} />
            {/await}
          {:else}
            {#await import("../Documents.svelte")}{@render pending()}{:then { default: Documents }}
              <Documents bind:this={page} {...given(at)} />
            {/await}
          {/if}
        </KindHead>
      {:else if written.ready && !written.error}<EmptyState title="Nothing written yet" />{/if}
    </div>
  </div>

  {#if deleted}<div class="undo" role="status"><span>{deleted.gone.length === 1 ? `“${deleted.gone[0].title || "Untitled"}” is` : `${deleted.gone.length} notes are`} in Trash</span><button type="button" class="text-button" onclick={() => void undo()}>Undo</button></div>{/if}
  {#if trash}<BlockTrash onclose={() => { trash = false; void written.loadAll(); }} onopen={(id) => { trash = false; void written.loadAll().then(() => { location.hash = `#notes/${id}`; }); }} />{/if}
  {#if naming}{#key naming}<NotebookDialog {...naming} folders={written.folders} notebooks={written.notebooks} onclose={() => (naming = null)}
      onsaved={async (id, made) => { const kind = naming?.kind; await written.load("notes"); if (made && kind === "notebook") filter = { notebook: id }; }} />{/key}{/if}
  {#if filing}{@const item = filing}<PlacePicker title={item.title} current={item.notebook} notebooks={written.notebooks} folders={written.folders} onpick={(id) => { void move(item, id); filing = null; }} onclose={() => (filing = null)} />{/if}
  {#if importing}<ImportDrawer {notebook} onclose={() => (importing = false)} onimported={(id) => { importing = false; void written.loadAll().then(() => { onPhone = true; location.hash = `#notes/${id}`; }); }} />{/if}
  {#if storage}<StorageDrawer preferences={written.preferences} onsaved={() => void written.load("notes")} onclose={() => (storage = false)} />{/if}
</div>

<style>
  .place { position: relative; display: grid; grid-template-columns: 330px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); height: 100%; }
  .place.folded { grid-template-columns: minmax(0, 1fr); }
  aside { display: flex; flex-direction: column; min-width: 0; min-height: 0; border-right: 1px solid var(--hairline); }
  .open { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .open:focus { outline: none; }
  .open[data-panel-fullscreen] { overflow: hidden; background: var(--solid-void); }
  /* The way out, in the corner where the canvas has it. */
  .leave { position: absolute; top: 20px; right: 12px; z-index: 5; padding: 4px; border: 1px solid var(--hairline); border-radius: min(10px, var(--r-panel)); background: var(--solid-panel); transform: translateY(var(--strip, 0)); transition: transform var(--motion-ms, 160ms) var(--motion-ease, ease-out); }
  /* Beside a panel at the right (SidePanel.svelte), not over its own button. */
  .open:has(:global(.side-panel)) > .leave { right: 332px; }
  .leave > :global(.icon-button) { width: 38px; }
  .beside { display: flex; flex: 1; gap: 2px; min-width: 0; overflow-x: auto; scrollbar-width: none; }
  .beside button { flex: none; max-width: 200px; height: var(--control-h); padding: 0 11px; overflow: hidden; border-radius: var(--r-control); background: none; color: var(--muted); font: 500 var(--fs-control) / 1.4 var(--font-ui); text-overflow: ellipsis; white-space: nowrap; }
  .beside button:is(:hover, [aria-current="page"]) { color: var(--ink); }
  :is(aside, .open)[hidden] { display: none; }
  .kind { position: relative; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); flex: 1; min-height: 0; }
  .undo { position: absolute; bottom: 18px; left: 50%; z-index: 6; display: flex; align-items: center; gap: 14px; max-width: calc(100% - 24px); padding: 5px 16px; border: 1px solid var(--hairline); border-radius: var(--r-card); background: var(--solid-raised); translate: -50% 0; }
  .undo span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .undo button { flex: none; }
  .error-banner { flex: none; margin: 8px 12px 0; }
  .error-banner span { flex: 1; }
  .back { flex: none; gap: 4px; height: 40px; margin-left: 10px; }
  .back > :global(svg) { rotate: 180deg; }
  @media (max-width: 760px) {
    .place { grid-template-columns: minmax(0, 1fr); }
    aside { border-right: 0; }
    .beside { visibility: hidden; }
  }
</style>
