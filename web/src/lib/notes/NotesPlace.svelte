<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { api } from "../api";
  import { pageQuery, BLOCK_DRAG_TYPE } from "../BlockEditor.svelte";
  import BlockTrash from "../BlockTrash.svelte";
  import EmptyState from "../EmptyState.svelte";
  import Icon from "../Icon.svelte";
  import { onBlockChange, transact } from "../live";
  import Loader from "../Loader.svelte";
  import NotebookDialog from "../NotebookDialog.svelte";
  import PageActions from "../PageActions.svelte";
  import type { SearchResult } from "../searchHits";
  import OverflowMenu, { type OverflowItem } from "../ui/OverflowMenu.svelte";
  import { noteLink } from "../workspace";
  import { usePageMenu, useWorkspaceContext, type PageHeadParts } from "../workspaceContext.svelte";
  import ImportDrawer from "./ImportDrawer.svelte";
  import KindHead from "./KindHead.svelte";
  import NotesList from "./NotesList.svelte";
  import PlacePicker from "./PlacePicker.svelte";
  import { dayOf, inFilter, isNoteKind, itemKey, matches, shownTitle, type KindPage, type NoteFilter, type NoteItem, type NoteKind } from "./place";
  import StorageDrawer from "./StorageDrawer.svelte";
  import { Written } from "./written.svelte";

  /**
   * Notes: one list of everything written, and what is open beside it. App says what to show (`view` and `open`, the
   * address); this place shows it once what was open is saved, and tells App whenever something else shows.
   */
  let { view, open, revision = 0, demo = false, onitem }: {
    view: NoteKind;
    open: number | "new" | null;
    revision?: number;
    demo?: boolean;
    onitem: (view: NoteKind, id: number | null, title: string) => void;
  } = $props();

  const LAST = "kitty.notes.last", FOLDED = "kitty.notes.list";
  const pane = useWorkspaceContext();
  const written = new Written();
  /** The page's own controls and menu (KindHead); drawn beside this place's. */
  const head = $state<PageHeadParts>({ tabs: null, menu: [], actions: null });
  type Shown = { kind: NoteKind; open: number | null; fresh: boolean };
  let shown = $state.raw<Shown | null>(null);
  let page = $state<(KindPage & { isCanvasFullscreen?: () => boolean; dropBlocks?: (page: number, ids: string[]) => void }) | undefined>();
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
  function resolve(kind: NoteKind, id: number | "new" | null): Shown | null {
    if (id !== null || kind !== "notes") return { kind, open: id === "new" ? null : id, fresh: id === "new" };
    const last = lastOpen(), newest = written.items[0];
    if (last?.open && holds({ kind: last.kind, id: last.open })) return last;
    return newest ? { kind: newest.kind, open: newest.id, fresh: false } : null;
  }
  let moving = false;
  /** What App was last told, which comes back as the address. */
  let told = "";
  /** What was asked for last; it is where a move under way ends. */
  let wanted: Shown | null = null;
  async function go(next: Shown) {
    wanted = next;
    // The address goes on naming what is on screen until the question is answered.
    if (moving) { if (stuck && shown) report(shown.kind, shown.open); return; }
    moving = true;
    try {
      while (wanted) {
        const to: Shown = wanted;
        if (shown && !to.fresh && shown.kind === to.kind && shown.open === to.open) { wanted = null; report(to.kind, to.open); return; }
        if (!(await leave())) { wanted = null; if (shown) report(shown.kind, shown.open); return; }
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
    report(next?.kind ?? "notes", next?.open ?? null);
  }
  /** Answers the question that stands while something could not be saved. */
  let stuck = $state.raw<((choice: "again" | "discard" | "stay") => void) | null>(null);
  /** Saves what is on screen before it goes. What cannot be saved stays, and is asked about once. */
  async function leave(): Promise<boolean> {
    while (page && !(await within(page.flush()))) {
      if (!page.hasUnsavedChanges()) return false;
      if (shown) report(shown.kind, shown.open);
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
  const titleOf = (kind: NoteKind, id: number | null) => written.items.find((item) => item.kind === kind && item.id === id)?.title ?? "";
  function report(kind: NoteKind, id: number | null, title = titleOf(kind, id)) {
    told = `${kind}/${id}`;
    if (id !== null) try { localStorage.setItem(LAST, `${kind}/${id}`); } catch { /* Opens the newest next time. */ }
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
      if (shown && shown.kind === kind && shown.open === id) { wanted = null; return; }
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
  const all = $derived(beyond.length ? [...written.items, ...beyond.filter((item) => !holds(item))] : written.items);
  const items = $derived(all.filter((item) => inFilter(item, filter) && (!query.trim() || matches(item, query.trim()) || found.has(itemKey(item)))));
  const current = $derived(shown?.open ? `${shown.kind}/${shown.open}` : "");
  const openItem = $derived(all.find((item) => itemKey(item) === current));

  const phone = new MediaQuery("(max-width: 760px)");
  let folded = $state(false), onPhone = $state(false);
  try { folded = localStorage.getItem(FOLDED) === "closed"; } catch { /* Open. */ }
  // A phone starts at the list, unless the address names one thing.
  untrack(() => { onPhone = open !== null; });
  /** Whether a phone shows the list, and with it nothing of what is open behind it. */
  const listOnly = $derived(phone.current && !onPhone);
  function fold(on: boolean) {
    folded = on;
    try { localStorage.setItem(FOLDED, on ? "closed" : "open"); } catch { /* It still folds. */ }
  }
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
  async function remove(item: NoteItem) {
    // What Trash keeps goes there unasked, with Undo; a map is gone for good.
    if (item.kind === "schema" && !confirm(`Delete “${item.title || "Untitled"}” for good? Maps do not go to Trash.`)) return;
    const isOpen = itemKey(item) === current;
    // Its last words are saved first, so Trash holds all of it; then the newest revision is the one deleted.
    if (isOpen && (stuck || !(await leave()))) return;
    await written.load(item.kind);
    const at = items.findIndex((one) => itemKey(one) === itemKey(item)), revision = written.items.find((one) => itemKey(one) === itemKey(item))?.revision ?? item.revision;
    const near = items[at + 1] ?? items[at - 1];
    const done = await act(item.kind, async () => {
      if (item.kind === "notes") await api(`/notes/pages/${item.id}/delete`, { revision, confirm: true });
      else if (item.kind === "documents") await api(`/documents/${item.id}/delete`, { revision });
      else await api(`/${item.kind}/delete`, { id: item.id, revision, ...(item.kind === "schema" ? { confirm: true } : {}) });
      if (item.kind !== "schema") offerUndo(item, isOpen);
    });
    if (!done || itemKey(item) !== current) return;
    const next = near ?? written.items.find((one) => itemKey(one) !== itemKey(item));
    put(next ? { kind: next.kind, open: next.id, fresh: false } : null);
    onPhone = false;
  }
  /** What was deleted last, while it can still be brought back with one press. */
  let deleted = $state.raw<{ item: NoteItem; wasOpen: boolean } | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | undefined;
  function offerUndo(item: NoteItem, wasOpen: boolean) {
    deleted = { item, wasOpen };
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => (deleted = null), 10_000);
  }
  const TRASHED: Partial<Record<NoteKind, string>> = { notes: "page", "quick-notes": "quick_note", sheets: "sheet", documents: "document" };
  async function undo() {
    const last = deleted;
    if (!last) return;
    clearTimeout(undoTimer);
    deleted = null;
    await act(last.item.kind, async () => {
      const { items: kept } = await api<{ items: { id: string; page_id: string; type: string; root: { type: string; number: number | null } }[] }>("/blocks/trash");
      const found = kept.find((one) => one.id === one.page_id && one.root.type === TRASHED[last.item.kind] && one.root.number === last.item.id);
      if (!found) throw new Error("It is no longer in Trash.");
      await api("/blocks/trash/restore", { id: found.id });
    });
    if (last.wasOpen && !error) choose(last.item);
  }
  const actions = (item: NoteItem): OverflowItem[] => [
    { label: "Open in new tab", onselect: () => choose(item, true) },
    ...(item.favourite === null ? [] : [{ label: item.favourite ? "Remove from favourites" : "Add to favourites", onselect: () => void favour(item) }]),
    ...(item.kind === "notes" ? [{ label: "Move to notebook…", onselect: () => (filing = item) }] : []),
    { separator: true },
    { label: item.kind === "schema" ? "Delete…" : "Delete", danger: true, onselect: () => void remove(item) },
  ];
  usePageMenu(() => listOnly ? [] : [
    ...head.menu,
    ...(head.menu.length && openItem ? [{ separator: true as const }] : []),
    ...(phone.current ? [] : [{ label: folded ? "Show the list" : "Hide the list", onselect: () => fold(!folded) }]),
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
  export const isCanvasFullscreen = () => page?.isCanvasFullscreen?.() ?? false;
  export const newCanvasPage = async () => { await page?.create(); };

  $effect(() => { if (pane.active) { void revision; untrack(() => void written.loadAll()); } });
  onMount(() => {
    const day = setInterval(() => { if (dayOf(new Date()) !== dayOf(written.now)) written.now = new Date(); }, 60_000);
    const stop = written.follow(onBlockChange);
    return () => { clearInterval(day); clearTimeout(undoTimer); stop(); };
  });
  const changed = (kind: NoteKind) => () => void written.load(kind);
  const given = (at: Shown) => ({ open: at.open, fresh: at.fresh, onopened: (id: number | null, title: string) => opened(at.kind, id, title), onchanged: changed(at.kind) });
</script>

<!-- A link on a phone shows what it names, even what was open behind the list. -->
<svelte:window onhashchange={() => { if (pane.active && noteLink(location.hash.slice(1))?.id) onPhone = true; }} />
{#snippet problem()}
  {#if error || written.error}<p class="error-banner" role="alert"><span>{error || written.error}</span><button type="button" class="icon-button" aria-label="Dismiss" onclick={() => { error = ""; written.dismiss(); }}><Icon name="close" size={13} /></button></p>{/if}
{/snippet}
{#snippet pending()}<Loader kind="view" label="" />{/snippet}

<PageActions>
  {#if folded && !phone.current}<button type="button" class="icon-button" aria-label="Show the list" title="Show the list" onclick={() => fold(false)}><Icon name="sidebar-open" size={16} /></button>{/if}
  <OverflowMenu items={makes} label="New">
    {#snippet trigger(button)}<button type="button" class="button primary" {...button}><Icon name="plus" size={15} />New</button>{/snippet}
  </OverflowMenu>
  {#if head.actions && !listOnly}{@render head.actions()}{/if}
</PageActions>

<div class="place" class:folded={folded && !phone.current} data-fills-window>
  <aside hidden={phone.current ? onPhone : folded}>
    {#if listOnly}{@render problem()}{/if}
    <NotesList {items} {current} bind:filter bind:query notebooks={written.notebooks} folders={written.folders} now={written.now} ready={written.ready && !written.error} {actions}
      onopen={choose} ontoday={() => void today()} onname={(kind, id) => (naming = { kind, id })} ontrash={() => (trash = true)} onstorage={() => (storage = true)} onblocks={dropped} />
  </aside>
  <div class="open" hidden={listOnly}>
    {#if phone.current}<button type="button" class="back text-button" onclick={() => (onPhone = false)}><Icon name="chevron-right" size={16} />All notes</button>{/if}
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
              <Notes bind:this={page} {...given(at)} {revision} {demo} {notebook} pages={written.lists.pages} notebooks={written.notebooks} allowAi={written.preferences.allow_ai} />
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

  {#if deleted}<div class="undo" role="status"><span>“{deleted.item.title || "Untitled"}” is in Trash</span><button type="button" class="text-button" onclick={() => void undo()}>Undo</button></div>{/if}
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
  .open { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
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
  }
</style>
