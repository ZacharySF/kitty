<script lang="ts">
  import { tick } from "svelte";
  import Icon from "../Icon.svelte";
  import { loadClasses, type NoteClass } from "../noteClasses";
  import { BLOCK_DRAG_TYPE } from "../BlockEditor.svelte";
  import OverflowMenu, { type OverflowItem } from "../ui/OverflowMenu.svelte";
  import { wardrobe } from "../themes/wardrobe.svelte";
  import { toneOf } from "../ui/tile";
  import { useWorkspaceContext } from "../workspaceContext.svelte";
  import { Picked } from "./picked.svelte";
  import { groupsOf, itemKey, shortTime, type Folder, type NoteFilter, type NoteItem, type Notebook } from "./place";

  /** The one list of everything written: what is shown on top, a search, then the rows by day. Several rows can be chosen
      together; while they are, one bar at the foot says how many and deletes them. */
  let { items, current, visible, filter = $bindable("all"), query = $bindable(""), notebooks, folders, now, ready, onopen, ondelete, ontoday, onname, ontrash, onstorage, actions, onblocks }: {
    /** What passes the filter and the search, newest first. */
    items: NoteItem[];
    /** The `itemKey` of what is open. */
    current: string;
    /** Whether the list is on screen: not folded away, not behind what a phone shows. */
    visible: boolean;
    filter?: NoteFilter;
    query?: string;
    notebooks: Notebook[]; folders: Folder[];
    now: Date;
    ready: boolean;
    onopen: (item: NoteItem, newTab: boolean) => void;
    ondelete: (items: NoteItem[]) => Promise<void>;
    ontoday: () => void;
    /** Name a new folder or notebook (id 0), or change one. */
    onname: (kind: "folder" | "notebook", id: number) => void;
    ontrash: () => void;
    onstorage: () => void;
    /** What can be done with a row, in its ⋯. */
    actions: (item: NoteItem) => OverflowItem[];
    /** Blocks of the open page were dropped on a page's row. */
    onblocks: (page: number, event: DragEvent) => void;
  } = $props();

  let found = $state.raw<NoteClass[]>([]);
  const classes = $derived(new Map(wardrobe.dress(found).map((one) => [one.id, one])));
  // Asked for once per class that a row names and is not known yet: it may have been made since, here or elsewhere.
  const asked = new Set<number>();
  $effect(() => {
    const fresh = items.flatMap(({ subject }) => (subject === null || classes.has(subject) || asked.has(subject) ? [] : [subject]));
    if (!fresh.length) return;
    for (const id of fresh) asked.add(id);
    loadClasses(true).then((all) => (found = all)).catch(() => { /* Rows go without a class colour. */ });
  });

  const KINDS = [["all", "All notes"], ["quick-notes", "Quick notes"], ["sheets", "Sheets"], ["schema", "Maps"], ["documents", "Documents"]] as const;
  const ICONS: Partial<Record<NoteItem["kind"], string>> = { "quick-notes": "quick-notes", sheets: "sheets", schema: "schema", documents: "documents" };
  const book = $derived(typeof filter === "object" ? notebooks.find((one) => one.id === (filter as { notebook: number }).notebook) : undefined);
  const heading = $derived(book?.title ?? KINDS.find(([id]) => id === filter)?.[1] ?? "All notes");
  const groups = $derived(groupsOf(items, now));

  const folderPath = (id: number | null) => {
    const parts: string[] = [], seen = new Set<number>();
    for (let at = folders.find((one) => one.id === id); at && !seen.has(at.id); at = folders.find((one) => one.id === at!.parent_id)) { seen.add(at.id); parts.unshift(at.title); }
    return parts.join(" / ");
  };
  const choices = $derived.by<OverflowItem[]>(() => {
    const pick = (one: Notebook): OverflowItem => ({ label: one.title, checked: book?.id === one.id, onselect: () => (filter = { notebook: one.id }) });
    const loose = notebooks.filter((one) => one.folder_id === null);
    return [
      ...KINDS.map(([id, label]): OverflowItem => ({ label, checked: filter === id, onselect: () => (filter = id) })),
      ...(loose.length ? [{ separator: true as const, label: "Notebooks" }, ...loose.map(pick)] : []),
      ...folders.flatMap((folder) => {
        // Its name stands over its notebooks and opens what can be changed about it, with none inside too.
        const inside = notebooks.filter((one) => one.folder_id === folder.id);
        return [{ separator: true as const }, { label: folderPath(folder.id), icon: "edit", onselect: () => onname("folder", folder.id) }, ...inside.map(pick)];
      }),
      { separator: true },
      ...(book ? [{ label: `Rename or move “${book.title}”…`, onselect: () => onname("notebook", book.id) }] : []),
      { label: "New notebook…", onselect: () => onname("notebook", 0) },
      { label: "New folder…", onselect: () => onname("folder", 0) },
      { separator: true },
      { label: "Trash…", onselect: ontrash },
      { label: "Storage and privacy…", onselect: onstorage },
    ];
  });

  function tone(item: NoteItem): string | null {
    const own = item.subject === null ? null : classes.get(item.subject);
    if (own) return own.color ?? toneOf(own.name);
    const at = item.notebook === null ? undefined : notebooks.find((one) => one.id === item.notebook);
    return at ? toneOf(at.title) : null;
  }
  /** Rows draw their ⋯ while the pointer or the caret is on them, or their menu is open. */
  let pointed = $state(""), focused = $state(""), menu = $state(""), target = $state("");
  // What opens from a link, a search or New comes into sight in the list.
  let rows = $state<HTMLElement>();
  $effect(() => {
    if (!current || !ready || !visible) return;
    void tick().then(() => rows?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" }));
  });

  // ── Several at once ───────────────────────────────────────────────────────
  const pane = useWorkspaceContext();
  const picked = new Picked();
  const order = $derived(groups.flatMap((group) => group.items.map(itemKey)));
  /** What is chosen and shown: a row the search or the filter hides is neither counted nor deleted. */
  const chosen = $derived(picked.some ? items.filter((item) => picked.has(itemKey(item))) : []);
  let bar = $state<HTMLElement>();
  const rowOf = (key: string) => rows?.querySelector<HTMLElement>(`[data-key="${key}"]`);
  /** The pointer that is down: how it began, and what it has done, so its click does nothing more. */
  let kind = "", used = false, sweep = "", hold: ReturnType<typeof setTimeout> | undefined, at = { x: 0, y: 0 };
  function down(event: PointerEvent, key: string) {
    kind = event.pointerType;
    used = false;
    sweep = "";
    if (event.button !== 0) return;
    at = { x: event.clientX, y: event.clientY };
    // A finger or the pen resting on a row chooses it; from the rows' left edge a drag chooses all it passes.
    if (kind !== "mouse") hold = setTimeout(() => { used = true; sweep = ""; picked.toggle(key); }, 450);
    if (kind !== "touch" && event.clientX - (event.currentTarget as HTMLElement).getBoundingClientRect().left < 24) sweep = key;
  }
  function move(event: PointerEvent) {
    if (Math.hypot(event.clientX - at.x, event.clientY - at.y) > 8) clearTimeout(hold);
    if (!sweep) return;
    const over = (event.target as Element).closest<HTMLElement>("[data-key]")?.dataset.key;
    if (!over || (over === sweep && !used)) return;
    if (!used) picked.from(sweep);
    used = true;
    picked.range(over, order);
  }
  function up() {
    clearTimeout(hold);
    sweep = "";
  }
  function press(event: MouseEvent, item: NoteItem) {
    const key = itemKey(item), pointer = event.detail > 0;
    if (pointer && used) return;
    if (event.shiftKey) picked.range(key, order, current);
    else if (event.ctrlKey || event.metaKey) picked.toggle(key, order.includes(current) ? current : "");
    else if (pointer && kind !== "mouse" && chosen.length) picked.toggle(key);
    else {
      picked.clear();
      picked.from(key);
      return onopen(item, false);
    }
    rowOf(key)?.focus({ preventScroll: true });
  }
  async function remove() {
    const gone = chosen;
    picked.clear();
    await ondelete(gone);
    await tick();
    if (document.activeElement === document.body) rows?.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
  }
  /** The list's keys, with the focus in it or, while rows are chosen, nowhere in particular. */
  function keydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (!pane.active || !visible || event.altKey) return;
    if (!rows?.contains(target) && !(chosen.length && (bar?.contains(target) || target === document.body || target.matches('main, [data-kitty-panel="view"]')))) return;
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && !event.shiftKey && event.key.toLowerCase() === "a") picked.all(order);
    else if (chosen.length && !ctrl && (event.key === "Delete" || event.key === "Backspace")) void remove();
    else if (chosen.length && event.key === "Escape") picked.clear();
    else return;
    event.preventDefault();
  }
  /** ↑ and ↓ step from row to row; with Shift they choose on the way, and Ctrl Enter adds the one they are on. */
  function step(event: KeyboardEvent) {
    const key = (document.activeElement as HTMLElement).dataset.key, adds = event.key === "Enter" && (event.ctrlKey || event.metaKey);
    if (!key || (!adds && event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    if (adds) return picked.toggle(key);
    const next = order[order.indexOf(key) + (event.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    if (event.shiftKey) picked.range(next, order, key);
    else picked.from(next);
    rowOf(next)?.focus();
  }
</script>

<svelte:window onkeydowncapture={keydown} onpointerup={up} onpointercancel={up} />
<div class="head">
  <div class="top">
    <OverflowMenu items={choices} label="Show" placement="bottom-start">
      {#snippet trigger(props)}<button type="button" class="which" title={heading} {...props}><span>{heading}</span><Icon name="chevron-down" size={14} /></button>{/snippet}
    </OverflowMenu>
    <button type="button" class="icon-button" aria-label="Today's page" title="Today's page" onclick={ontoday}><Icon name="calendar" size={16} /></button>
  </div>
  <label class="search-field"><Icon name="search" size={15} /><input type="search" aria-label="Search notes" placeholder="Search" bind:value={query} /></label>
</div>
<!-- svelte-ignore a11y_no_noninteractive_element_interactions (↑ and ↓ step from row to row) -->
<nav bind:this={rows} aria-label="Everything written" class:choosing={chosen.length > 0} onkeydown={step} onpointermove={move}>
  {#each groups as group (group.label)}
    <h2>{group.label}</h2>
    {#each group.items as item (itemKey(item))}
      {@const key = itemKey(item)}
      {@const colour = tone(item)}
      <div class="slot" class:target={target === key} role="presentation" onpointerenter={() => (pointed = key)} onfocusin={() => (focused = key)}
        oncontextmenu={(event) => { event.preventDefault(); if (!used && !chosen.length && kind !== "touch") menu = key; }}>
        <button type="button" class="row choice" data-key={key} aria-current={key === current ? "page" : undefined} aria-pressed={chosen.length ? picked.has(key) : undefined}
          onpointerdown={(event) => down(event, key)} onmousedown={(event) => { if (event.shiftKey) event.preventDefault(); }} onclick={(event) => press(event, item)} onauxclick={(event) => { if (event.button === 1) { event.preventDefault(); onopen(item, true); } }}
          ondragover={(event) => { if (item.kind === "notes" && event.dataTransfer?.types.includes(BLOCK_DRAG_TYPE)) { event.preventDefault(); target = key; } }}
          ondragleave={() => (target = "")} ondrop={(event) => { target = ""; if (item.kind === "notes") onblocks(item.id, event); }}>
          <strong>{item.title || "Untitled"}</strong>
          <span class="line"><time datetime={item.at}>{shortTime(item.at, now)}</time>{item.text}</span>
          {#if colour}<i class="tone" style:background={colour}></i>{/if}
          {#if ICONS[item.kind]}<span class="kind"><Icon name={ICONS[item.kind]!} size={13} /></span>{/if}
        </button>
        {#if !chosen.length && [pointed, focused, menu].includes(key)}<div class="more"><OverflowMenu items={actions(item)} label={`${item.title || "Untitled"} actions`} bind:open={() => menu === key, (on) => (menu = on ? key : menu === key ? "" : menu)} /></div>{/if}
      </div>
    {/each}
  {:else}{#if ready}<p>{query ? "Nothing found" : "Nothing here yet"}</p>{/if}{/each}
</nav>
<p class="sr-only" role="status">{chosen.length ? `${chosen.length} selected` : ""}</p>
{#if chosen.length}
  <div class="bar" role="group" aria-label="Selected notes" bind:this={bar}>
    <span>{chosen.length} selected</span>
    <button type="button" class="button" aria-keyshortcuts="Delete" title="Delete · Del" onclick={() => void remove()}>Delete</button>
    <button type="button" class="icon-button" aria-label="Clear selection" aria-keyshortcuts="Escape" title="Clear selection · Esc" onclick={() => { picked.clear(); rowOf(current)?.focus({ preventScroll: true }); }}><Icon name="close" size={14} /></button>
  </div>
{/if}

<style>
  .head { display: grid; flex: none; gap: 8px; padding: 12px 12px 6px; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .which { display: inline-flex; align-items: center; gap: 6px; min-width: 0; height: var(--control-h-lg); padding: 0 6px; border-radius: var(--r-control); background: none; font: 650 17px / 1.3 var(--font-ui); letter-spacing: -0.01em; }
  .which span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .which:is(:hover, [aria-expanded="true"]) { background: var(--wash); }
  .search-field { flex: none; min-width: 0; height: 36px; padding: 0 12px; border-color: transparent; border-radius: min(10px, var(--r-panel)); background: var(--wash); }
  nav { flex: 1; min-height: 0; padding: 0 8px 20px; overflow: auto; overscroll-behavior: contain; }
  h2 { margin: 18px 14px 6px; color: var(--subtle); font: 600 12.5px / 1.3 var(--font-ui); letter-spacing: 0; }
  h2:first-child { margin-top: 10px; }
  /* Hundreds of rows: those out of sight are neither laid out nor painted. */
  .slot { position: relative; content-visibility: auto; contain-intrinsic-size: auto 64px; }
  .row { display: grid; gap: 3px; width: 100%; padding: 10px 34px 11px 14px; border-radius: min(10px, var(--r-panel)); background: none; text-align: left; user-select: none; }
  /* While rows are chosen the fill says which; the open one has it only if it is among them. */
  .choosing .row[aria-pressed="false"]:not(:hover) { background: none; }
  .target > .row { box-shadow: inset 0 0 0 2px var(--accent); }
  strong { overflow: hidden; font: 600 15px / 1.35 var(--font-ui); text-overflow: ellipsis; white-space: nowrap; }
  .line { overflow: hidden; color: var(--muted); font: 400 13.5px / 1.4 var(--font-ui); text-overflow: ellipsis; white-space: nowrap; }
  time { margin-right: 8px; color: color-mix(in srgb, var(--ink) 82%, transparent); }
  .tone { position: absolute; top: 16px; right: 14px; width: 8px; height: 8px; border-radius: 50%; }
  .kind { position: absolute; right: 12px; bottom: 12px; display: grid; color: var(--subtle); }
  .more { position: absolute; top: 50%; right: 4px; translate: 0 -50%; }
  /* The menu takes the corner its row's marks stand in. */
  .slot:has(.more) :is(.tone, .kind) { visibility: hidden; }
  nav > p { margin: 24px 14px; color: var(--muted); }
  .bar { display: flex; align-items: center; flex: none; gap: 6px; padding: 8px 8px 8px 22px; border-top: 1px solid var(--hairline); }
  .bar span { flex: 1; font-variant-numeric: tabular-nums; }
</style>
