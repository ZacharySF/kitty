<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { api } from "./api";
  import { prefersReducedMotion } from "./appearance";
  import EmptyState from "./EmptyState.svelte";
  import { goalHash } from "./goals/goals";
  import { mountGraph2D } from "./graph2d";
  import type { GraphNode, GraphLink, GraphRenderer } from "./graph3d";
  import { graphPhysics } from "./graphPreferences";
  import Icon from "./Icon.svelte";
  import { onBlockChange } from "./live";
  import EditDrawer from "./ui/EditDrawer.svelte";
  import Select from "./ui/Select.svelte";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /**
   * Aspire: things to do some day, typed in one line. Each is a block of the Aspire note page
   * (kitty.core.aspire), so its [[links]], #tags and references connect it like any note. The
   * page is the map: aspirations in the accent, what they link (and what links them) around them;
   * drag an aspiration onto any node to link it (an arrow from it to that node), or pick one in
   * its drawer's Link to. The list beside it holds the same nodes for the keyboard and screen readers.
   */
  type Kind = "aspiration" | "note" | "goal" | "tag" | "topic";
  type AspireNode = { id: string; kind: Kind; label: string; ref: string | number | null; text?: string; number?: number; type?: string };
  type AspireMap = { page: { id: string; number: number } | null; nodes: AspireNode[]; links: { source: string; target: string; kind: string }[] };

  let { revision = 0 }: { revision?: number } = $props();
  const pane = useWorkspaceContext();
  /** What is typed but not saved yet survives a reload or a closed tab. */
  const DRAFT = "kitty.aspire.draft";
  const KINDS: Record<Kind, string> = { aspiration: "Aspiration", note: "Note", goal: "Goal", tag: "Tag", topic: "Topic" };
  /** Roots other than note pages that link an aspiration, and the view that opens each. */
  const ROOTS: Record<string, { label: string; hash: string }> = {
    document: { label: "Document", hash: "#documents" },
    quick_note: { label: "Quick note", hash: "#quick-notes" },
    sheet: { label: "Sheet", hash: "#sheets" },
  };

  let draft = $state(readDraft());
  let saving = $state(false);
  let captureError = $state("");
  let data = $state.raw<AspireMap | null>(null);
  let loadError = $state("");
  let listOpen = $state(false);
  let editing = $state.raw<AspireNode | null>(null);
  let editText = $state("");
  let editError = $state("");
  /** What the last link did, for screen readers; a failed link's message shows over the map. */
  let said = $state("");
  let linkError = $state("");
  let editBusy = $state(false);
  let field = $state<HTMLInputElement>();
  let container = $state<HTMLDivElement>();
  let graph = $state.raw<GraphRenderer | null>(null);
  let shown: { nodes: GraphNode[]; links: GraphLink[] } | null = null;
  let loads = 0;

  function readDraft() {
    try { return localStorage.getItem(DRAFT) ?? ""; } catch { return ""; }
  }
  $effect(() => {
    const value = draft;
    try { if (value) localStorage.setItem(DRAFT, value); else localStorage.removeItem(DRAFT); } catch { /* The field still holds it. */ }
  });

  const aspirations = $derived(data?.nodes.filter(node => node.kind === "aspiration") ?? []);
  const linked = $derived(data?.nodes.filter(node => node.kind !== "aspiration") ?? []);
  const graphData = $derived(data && {
    nodes: data.nodes.map((node): GraphNode => ({ id: node.id, label: node.label, group: KINDS[node.kind], accent: node.kind === "aspiration",
      detail: node.type ? ROOTS[node.type]?.label : undefined })),
    links: data.links.map(link => ({ source: link.source, target: link.target, directed: true })),
  });
  /** Every node's neighbours, either way along a link: the list's and the drawer's connections. */
  const neighbours = $derived.by(() => {
    const byId = new Map(data?.nodes.map(node => [node.id, node]));
    const found = new Map<string, AspireNode[]>();
    for (const { source, target } of data?.links ?? []) for (const [from, to] of [[source, target], [target, source]]) {
      const other = byId.get(to);
      const list = found.get(from) ?? [];
      if (other && !list.includes(other)) found.set(from, [...list, other]);
    }
    return found;
  });
  const kindOf = (node: AspireNode) => (node.type && ROOTS[node.type]?.label) || KINDS[node.kind];

  async function load() {
    const ticket = ++loads;
    try {
      const next = await api<AspireMap>("/aspire");
      if (ticket === loads) { data = next; loadError = ""; }
    } catch (cause) {
      if (ticket === loads) loadError = (cause as Error).message;
    }
  }
  $effect(() => { void revision; untrack(() => void load()); });

  async function capture() {
    const text = draft;
    if (saving || !text.trim()) return;
    saving = true;
    captureError = "";
    try {
      await api("/aspire", { text });
      // Text typed while it saved is the next thought: keep it.
      if (draft === text) draft = "";
      await load();
    } catch (cause) {
      captureError = (cause as Error).message;
    } finally {
      saving = false;
    }
  }

  /** An aspiration opens to edit; a note or goal opens in its view; a tag or topic shows its neighbourhood. */
  function open(node: AspireNode) {
    if (!pane.active) return;
    if (node.kind === "aspiration") {
      editing = node;
      editText = node.text ?? node.label;
      editError = "";
    } else if (node.kind === "note") {
      location.hash = node.type === "page" ? `#notes/${node.number}` : ROOTS[node.type ?? ""]?.hash ?? "#notes";
    } else if (node.kind === "goal" && node.ref !== null) {
      location.hash = goalHash(node.ref);
    } else {
      graph?.focus(node.id);
    }
  }

  async function saveEdit() {
    if (!editing || editBusy) return;
    editBusy = true;
    editError = "";
    try {
      await api(`/aspire/${encodeURIComponent(String(editing.ref))}`, { text: editText });
      editing = null;
      await load();
    } catch (cause) {
      editError = (cause as Error).message;
    } finally {
      editBusy = false;
    }
  }

  /** Link aspiration `from` to the map node `target`: a block under it holds the node's [[link]], #tag or ((reference)). */
  async function linkTo(from: AspireNode, target: string) {
    linkError = "";
    const name = data?.nodes.find(node => node.id === target)?.label ?? "it";
    try {
      const made = await api<{ seq: number | null }>(`/aspire/${encodeURIComponent(String(from.ref))}/link`, { target });
      await load();
      said = made.seq === null ? `${from.label} already links to ${name}` : `Linked ${from.label} to ${name}`;
      const fresh = data?.nodes.find(node => node.id === from.id);
      if (fresh && editing?.id === from.id) { editing = fresh; editText = fresh.text ?? fresh.label; }
    } catch (cause) {
      linkError = (cause as Error).message;
    }
  }

  $effect(() => {
    const target = container;
    if (!target) return;
    let disposed = false;
    let mounted: GraphRenderer | null = null;
    const initial = untrack(() => graphData!);
    void mountGraph2D(target, {
      ...initial,
      layout: "force",
      allLinks: true,
      physics: graphPhysics(),
      reducedMotion: prefersReducedMotion(),
      active: untrack(() => pane.active),
      onSelect: (picked) => {
        const node = untrack(() => data?.nodes.find(item => item.id === picked.id));
        if (node) open(node);
      },
      canLink: (node) => node.accent === true,
      onLink: (from, to) => {
        const node = untrack(() => data?.nodes.find(item => item.id === from.id));
        if (node) void linkTo(node, to.id);
      },
    }).then((result) => {
      if (disposed) { result.destroy(); return; }
      mounted = result;
      shown = initial;
      graph = result;
    });
    return () => {
      disposed = true;
      mounted?.destroy();
      graph = null;
    };
  });
  $effect(() => {
    if (graph && graphData && graphData !== shown) {
      shown = graphData;
      graph.update(graphData);
    }
  });
  $effect(() => { graph?.setActive(pane.active); });

  onMount(() => {
    if (pane.active) field?.focus({ preventScroll: true });
    // A change saved anywhere (a note now linking an aspiration, an edit in Notes) redraws the map.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => void load(), 250); };
    const stopLive = onBlockChange(later);
    window.addEventListener("focus", later);
    return () => { clearTimeout(timer); stopLive(); window.removeEventListener("focus", later); };
  });
</script>

{#snippet row(node: AspireNode)}
  {@const links = neighbours.get(node.id) ?? []}
  <li data-node-id={node.id} class:aspiration={node.kind === "aspiration"}>
    <button type="button" onclick={() => open(node)}>{node.label}</button>
    {#if node.kind !== "aspiration"}<small class="kind">{kindOf(node)}</small>{/if}
    {#if links.length}<small class="links">{links.map(other => other.label).join(", ")}</small>{/if}
  </li>
{/snippet}

<section class="aspire" class:with-list={listOpen} aria-labelledby="aspire-title">
  <div class="map">
    {#if data && data.nodes.length}
      <div class="canvas" bind:this={container} aria-hidden="true"></div>
    {:else if data}
      <div class="empty">
        <EmptyState title="Nothing here yet"><p>Type anything you want to do, then press Enter.</p></EmptyState>
      </div>
    {/if}
  </div>

  <div class="float-row">
    <h1 id="aspire-title">Aspire</h1>
    <label class="capture" aria-busy={saving}>
      <Icon name="plus" size={14} />
      <input bind:this={field} bind:value={draft} aria-label="What do you want to do?" placeholder="What do you want to do?" maxlength="2000"
        title="Enter saves it" enterkeyhint="done" onkeydown={(event) => { if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); void capture(); } }} />
      <kbd aria-hidden="true">Enter</kbd>
    </label>
    <div class="tools" role="toolbar" aria-label="Map controls">
      <button type="button" class="pill" aria-pressed={listOpen} onclick={() => (listOpen = !listOpen)}><Icon name="menu" size={14} />List</button>
      <button type="button" class="icon-button" aria-label="Fit all" title="Fit all" disabled={!graph} onclick={() => graph?.focus(null)}><Icon name="expand" size={14} /></button>
    </div>
  </div>

  <span class="sr-only" role="status">{said}</span>
  {#if captureError || loadError || linkError}
    <div class="float-notes">
      {#if captureError}<p class="note" role="alert">{captureError}</p>{/if}
      {#if linkError}<p class="note" role="alert">{linkError}</p>{/if}
      {#if loadError}<p class="note" role="alert">{loadError} <button type="button" class="pill" onclick={() => void load()}>Try again</button></p>{/if}
    </div>
  {/if}

  {#if listOpen && data}
    <aside class="list-drawer" aria-label="Aspire list">
      {#if aspirations.length}
        <h2>Aspirations</h2>
        <ul>{#each aspirations as node (node.id)}{@render row(node)}{/each}</ul>
      {/if}
      {#if linked.length}
        <h2>Linked</h2>
        <ul>{#each linked as node (node.id)}{@render row(node)}{/each}</ul>
      {/if}
      {#if !data.nodes.length}<p class="none">Nothing here yet.</p>{/if}
    </aside>
  {/if}
</section>

{#if editing}
  {@const links = neighbours.get(editing.id) ?? []}
  <EditDrawer title={editing.label} accent="var(--accent)" onclose={() => (editing = null)}>
    <label class="field">
      <span>Thought</span>
      <textarea bind:value={editText} rows="4" maxlength="2000"
        onkeydown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void saveEdit(); } }}></textarea>
    </label>
    <h3>Connections</h3>
    {#if links.length}
      <ul class="connections">
        {#each links as node (node.id)}
          <li><button type="button" class="text-button" onclick={() => open(node)}>{node.label}</button><small>{kindOf(node)}</small></li>
        {/each}
      </ul>
    {:else}
      <p class="hint">Drag it onto another node, or link it with [[a note]], a #tag or a goal's title.</p>
    {/if}
    {@const choices = (data?.nodes ?? []).filter(node => node.id !== editing?.id && !links.includes(node))}
    {#if choices.length}
      <div class="field">
        <span>Link to</span>
        <Select kind="search" label="Link to" placeholder="Pick a node…" value=""
          options={choices.map(node => ({ value: node.id, label: `${node.label} · ${kindOf(node)}` }))}
          onchange={(target) => { if (editing) void linkTo(editing, target); }} />
      </div>
    {/if}
    {#if editError}<p class="error" role="alert">{editError}</p>{/if}
    {#snippet footer()}
      <button type="button" class="pill ghost" onclick={() => { if (data?.page) location.hash = `#notes/${data.page.number}`; }}>Open in Notes</button>
      <button type="button" class="pill primary" disabled={editBusy || !editText.trim() || editText.trim() === editing?.text} title="Ctrl Enter"
        onclick={() => void saveEdit()}>Save changes</button>
    {/snippet}
  </EditDrawer>
{/if}

<style>
  /* One full-bleed surface: the map fills it and the capture field and list float over it. */
  .aspire {
    position: relative;
    height: calc(100dvh - var(--workbench-top, 0px) - 34px);
    min-height: 420px;
    overflow: hidden;
    border-radius: var(--r-panel);
    color: var(--ink);
  }
  .map {
    position: absolute;
    inset: 0;
  }
  .with-list .map {
    right: min(340px, 100%);
  }
  .canvas {
    position: absolute;
    inset: 0;
  }
  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 24px;
  }
  .float-row {
    position: absolute;
    top: 12px;
    left: 16px;
    right: 12px;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 10px;
    pointer-events: none;
  }
  .float-row > * {
    pointer-events: auto;
  }
  .float-row h1 {
    margin: 0;
    font-size: 22px;
    line-height: 1.2;
    pointer-events: none;
  }
  .capture {
    flex: 0 1 520px;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    height: var(--control-h-lg);
    margin-right: auto;
    padding: 0 6px 0 12px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
    background: color-mix(in srgb, var(--solid-panel, #1c1c1c) 94%, transparent);
    box-shadow: var(--overlay-shadow);
    color: var(--muted);
  }
  .capture:focus-within {
    border-color: var(--accent);
  }
  :global(:root body) .capture input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: 400 var(--fs-control) var(--font-ui);
    outline: none;
  }
  .capture kbd {
    padding: 1px 6px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-item, 4px);
    color: var(--muted);
    font: 400 11px var(--font-code);
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
    /* No backdrop blur: the map under it redraws every frame. */
    background: color-mix(in srgb, var(--solid-panel, #1c1c1c) 94%, transparent);
    box-shadow: var(--overlay-shadow);
  }
  .pill[aria-pressed="true"] {
    background: var(--select-fill, color-mix(in srgb, var(--ink) 12%, transparent));
    border-color: transparent;
    color: var(--select-ink, var(--ink));
  }
  .pill.ghost {
    border-color: transparent;
    background: transparent;
  }
  .float-notes {
    position: absolute;
    top: 60px;
    left: 16px;
    z-index: 3;
    max-width: min(520px, calc(100% - 32px));
  }
  .note {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    padding: 6px 10px;
    border-radius: var(--r-field);
    background: color-mix(in srgb, var(--solid-panel, #1c1c1c) 94%, transparent);
    color: var(--error);
    font-size: 13px;
  }
  /* The list: a drawer docked to the right edge under the control row. */
  .list-drawer {
    position: absolute;
    top: 60px;
    right: 0;
    bottom: 0;
    z-index: 2;
    width: min(340px, 100%);
    overflow: auto;
    padding: 6px 6px 12px;
    border-top: 1px solid var(--hairline);
    border-left: 1px solid var(--hairline);
    border-top-left-radius: var(--r-panel);
    background: color-mix(in srgb, var(--solid-panel, #1c1c1c) 94%, transparent);
  }
  .list-drawer h2 {
    margin: 8px 8px 4px;
    color: var(--muted);
    font: 600 var(--fs-label) var(--font-ui);
  }
  .list-drawer h2 + ul + h2 {
    padding-top: 10px;
    border-top: 1px solid var(--hairline);
  }
  .list-drawer ul {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .list-drawer li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    column-gap: 8px;
    padding: 5px 8px;
    border-radius: var(--r-item, 8px);
  }
  .list-drawer li:hover {
    background: var(--wash, color-mix(in srgb, var(--ink) 7%, transparent));
  }
  .list-drawer li button {
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: 400 13px var(--font-ui);
    text-align: left;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .list-drawer li.aspiration button {
    font-weight: 600;
  }
  .list-drawer li.aspiration button::before {
    content: "";
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-right: 7px;
    border-radius: 50%;
    background: var(--accent);
    vertical-align: 1px;
  }
  .kind,
  .links,
  .none,
  .hint {
    color: var(--muted);
    font-size: 12px;
  }
  .links {
    grid-column: 1 / -1;
    overflow-wrap: anywhere;
  }
  .none {
    padding: 24px 12px;
  }
  .field {
    display: grid;
    gap: 6px;
    font: 600 var(--fs-label) var(--font-ui);
  }
  .field textarea {
    resize: vertical;
    font: 400 14px var(--font-ui);
  }
  h3 {
    margin: 8px 0 0;
    padding-top: 10px;
    border-top: 1px solid var(--hairline);
    font: 600 var(--fs-label) var(--font-ui);
  }
  .connections {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .connections li {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .connections small {
    color: var(--muted);
  }
  .hint {
    margin: 0;
  }
  .error {
    margin: 0;
    color: var(--error);
    font-size: 13px;
  }
  @media (max-width: 760px) {
    .float-row {
      flex-wrap: wrap;
    }
    .float-row h1 {
      display: none;
    }
    .capture {
      flex: 1 1 100%;
      margin-right: 0;
    }
    .tools {
      margin-left: auto;
    }
    .list-drawer,
    .float-notes {
      top: 104px;
    }
  }
</style>
