<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { api } from "./api";
  import { prefersReducedMotion } from "./appearance";
  import EmptyState from "./EmptyState.svelte";
  import { goalHash } from "./goals/goals";
  import { buildStore } from "./build.svelte";
  import { mountGraph, type GraphHandle, type GraphLink, type GraphNode } from "./graph";
  import Icon from "./Icon.svelte";
  import { onBlockChange } from "./live";
  import PageActions from "./PageActions.svelte";
  import FullscreenButton from "./ui/FullscreenButton.svelte";
  import Select from "./ui/Select.svelte";
  import { useWorkspaceContext } from "./workspaceContext.svelte";

  /**
   * Aspire: things to do some day, typed in one line. Each is a block of the Aspire note page
   * (kitty.core.aspire), so its [[links]], #tags and references connect it like any note. The
   * page is the map: aspirations in the accent, what they link (and what links them) around them;
   * drag an aspiration onto any node to link it (an arrow from it to that node), or pick one under
   * Link to in its panel. The list holds the same nodes, for the keyboard and screen readers too.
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
  /** The aspiration open in the panel at the right. */
  let editing = $state.raw<AspireNode | null>(null);
  let editText = $state("");
  let editError = $state("");
  /** What the last link did, for screen readers; a failed link's message shows over the map. */
  let said = $state("");
  let linkError = $state("");
  let editBusy = $state(false);
  let container = $state<HTMLDivElement>();
  let graph = $state.raw<GraphHandle | null>(null);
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
  /** Every node's neighbours, either way along a link: the list's and the panel's connections. */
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

  /** The panel follows its aspiration as the map now has it. */
  function refresh(id: string) {
    const fresh = data?.nodes.find(node => node.id === id);
    if (fresh) { editing = fresh; editText = fresh.text ?? fresh.label; }
  }

  async function saveEdit() {
    if (!editing || editBusy) return;
    editBusy = true;
    editError = "";
    try {
      const { id, ref } = editing;
      await api(`/aspire/${encodeURIComponent(String(ref))}`, { text: editText });
      await load();
      if (editing?.id === id) refresh(id);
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
      if (editing?.id === from.id) refresh(from.id);
    } catch (cause) {
      linkError = (cause as Error).message;
    }
  }

  $effect(() => {
    const target = container;
    if (!target) return;
    let disposed = false;
    let mounted: GraphHandle | null = null;
    const initial = untrack(() => graphData!);
    void mountGraph(target, {
      ...initial,
      layout: "force",
      allLinks: true,
      physics: untrack(() => buildStore.build.ui.graph.physics),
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
  $effect(() => { graph?.setActive(pane.active && !listOpen); });

  onMount(() => {
    // A change saved anywhere (a note now linking an aspiration, an edit in Notes) redraws the map.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => void load(), 250); };
    const stopLive = onBlockChange(later);
    window.addEventListener("focus", later);
    return () => { clearTimeout(timer); stopLive(); window.removeEventListener("focus", later); };
  });
</script>

<PageActions>
  {#if data?.nodes.length}
    {#if !listOpen}<button type="button" class="icon-button" aria-label="Fit all" title="Fit all" disabled={!graph} onclick={() => graph?.focus(null)}><Icon name="zoom-fit" size={15} /></button>{/if}
    <button type="button" class="icon-button" aria-label="List view" title="List view" aria-pressed={listOpen} onclick={() => (listOpen = !listOpen)}><Icon name="menu" size={15} /></button>
  {/if}
  <FullscreenButton />
</PageActions>

{#snippet rows(nodes: AspireNode[])}
  {#each nodes as node (node.id)}
    {@const links = neighbours.get(node.id) ?? []}
    <li data-node-id={node.id}>
      <button type="button" class="row choice" class:aspiration={node.kind === "aspiration"} aria-label={node.label} aria-current={editing?.id === node.id ? "true" : undefined} onclick={() => open(node)}>
        <span class="title">{node.label}</span>{#if node.kind !== "aspiration"}<small>{kindOf(node)}</small>{/if}
        {#if links.length}<small class="links">{links.map(other => other.label).join(", ")}</small>{/if}
      </button>
    </li>
  {/each}
{/snippet}

<section class="aspire" class:listed={listOpen} class:open={editing} data-fills-window aria-label="Aspire">
  <div class="main">
    {#if data?.nodes.length}
      <div class="canvas" bind:this={container} aria-hidden="true"></div>
    {:else if data}
      <div class="empty"><EmptyState title="Nothing here yet" /></div>
    {/if}

    <div class="top">
      <label class="capture" aria-busy={saving}>
        <Icon name="plus" size={15} />
        <input bind:value={draft} aria-label="What do you want to do?" placeholder="What do you want to do?" maxlength="2000"
          enterkeyhint="done" onkeydown={(event) => { if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); void capture(); } }} />
      </label>
      {#if captureError}<p class="error-banner" role="alert">{captureError}</p>{/if}
      {#if linkError}<p class="error-banner" role="alert">{linkError}</p>{/if}
      {#if loadError}<p class="error-banner" role="alert">{loadError}<button type="button" class="button" onclick={() => void load()}>Try again</button></p>{/if}
    </div>

    {#if listOpen && data}
      <ul class="row-list list" aria-label="Aspire list">{@render rows(aspirations)}{@render rows(linked)}</ul>
    {/if}
    <span class="sr-only" role="status">{said}</span>
  </div>

  {#if editing}
    {@const links = neighbours.get(editing.id) ?? []}
    {@const choices = (data?.nodes ?? []).filter(node => node.id !== editing?.id && !links.includes(node))}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Escape closes the panel from any field in it) -->
    <aside class="node" aria-label={editing.label} onkeydown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); editing = null; } }}>
      <header>
        <textarea bind:value={editText} rows="2" maxlength="2000" aria-label="Thought"
          onkeydown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void saveEdit(); } }}></textarea>
        {#if data?.page}<a class="icon-button" href={`#notes/${data.page.number}`} aria-label="Open in Notes" title="Open in Notes"><Icon name="notes" size={15} /></a>{/if}
        <button type="button" class="icon-button" aria-label="Close" title="Close" onclick={() => (editing = null)}><Icon name="close" size={15} /></button>
      </header>
      {#if editText.trim() && editText.trim() !== editing.text}
        <button type="button" class="button save" disabled={editBusy} title="Ctrl Enter" onclick={() => void saveEdit()}>Save</button>
      {/if}
      {#if editError}<p class="error-banner" role="alert">{editError}</p>{/if}
      <h3 class="section-head">Linked</h3>
      {#if links.length}
        <ul class="linked">
          {#each links as node (node.id)}
            <li><button type="button" onclick={() => open(node)}><span>{node.label}</span><small>{kindOf(node)}</small></button></li>
          {/each}
        </ul>
      {/if}
      {#if choices.length}
        <Select kind="search" label="Link to" placeholder="Link to…" value=""
          options={choices.map(node => ({ value: node.id, label: node.label, hint: kindOf(node) }))}
          onchange={(target) => { if (editing) void linkTo(editing, target); }} />
      {/if}
    </aside>
  {/if}
</section>

<style>
  .aspire {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .aspire.open {
    grid-template-columns: minmax(0, 1fr) 340px;
  }
  .main {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .canvas,
  .empty {
    position: absolute;
    inset: 0;
  }
  .empty {
    display: grid;
    place-items: center;
  }
  /* Hidden, not gone: the map keeps its places and its zoom while the list is open. */
  .listed :is(.canvas, .empty) {
    visibility: hidden;
  }
  /* The add field floats over the map; in the list it is the row above it, in the same place. */
  .top {
    position: relative;
    z-index: 1;
    display: grid;
    flex: none;
    gap: 8px;
    justify-items: start;
    padding: 12px var(--page-x);
    border-bottom: 1px solid transparent;
    pointer-events: none;
  }
  .top > * {
    pointer-events: auto;
  }
  .listed .top {
    border-color: var(--hairline);
  }
  .capture {
    display: flex;
    align-items: center;
    gap: 8px;
    width: min(420px, 100%);
    height: var(--control-h-lg);
    padding-inline: 11px;
    border: 1px solid var(--hairline);
    border-radius: var(--r-control);
    background: var(--solid-panel);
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
    outline: none;
  }
  .error-banner {
    margin: 0;
    background: var(--solid-panel);
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .list li {
    padding: 0;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 4px 12px;
    width: 100%;
    min-height: 46px;
    padding: 12px var(--page-x);
    background: none;
    font-size: var(--fs-control);
    text-align: left;
  }
  .row[aria-current="true"] {
    background: var(--wash);
  }
  .row:focus-visible {
    outline-offset: -3px;
  }
  .title {
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .aspiration .title {
    color: var(--ink);
    font-weight: 500;
  }
  small {
    color: var(--muted);
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  .links {
    grid-column: 1 / -1;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .node {
    display: grid;
    align-content: start;
    gap: 10px;
    min-width: 0;
    min-height: 0;
    padding: 12px 20px 24px;
    border-left: 1px solid var(--hairline);
    overflow-y: auto;
    overscroll-behavior: contain;
    animation: node-in var(--motion-ms, 140ms) var(--motion-ease, ease);
  }
  @keyframes node-in {
    from {
      opacity: 0;
      transform: translateX(8px);
    }
  }
  .node header {
    display: flex;
    align-items: flex-start;
    gap: 2px;
    margin-right: -8px;
  }
  /* The thought is its own title: it reads as one, and is a field once you point at it. */
  :global(:root body) .node textarea {
    flex: 1;
    min-width: 0;
    max-height: 40vh;
    margin-left: -9px;
    padding: 5px 8px;
    border-color: transparent;
    background: none;
    font-size: var(--fs-heading);
    font-weight: 600;
    line-height: 1.35;
    resize: none;
    field-sizing: content;
  }
  :global(:root body) .node textarea:is(:hover, :focus) {
    border-color: var(--hairline);
    background: var(--sunk);
  }
  .node h3 {
    margin: 10px 0 0;
  }
  .save {
    justify-self: start;
  }
  .linked {
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--hairline);
    list-style: none;
  }
  .linked li {
    border-bottom: 1px solid var(--hairline);
  }
  .linked button {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    padding: 10px 0;
    background: none;
    font-size: var(--fs-control);
    text-align: left;
  }
  .linked span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .linked button:hover span {
    color: var(--accent);
  }
  /* A phone shows the open aspiration instead of the map. */
  @media (max-width: 760px) {
    .aspire.open {
      grid-template-columns: minmax(0, 1fr);
    }
    .aspire.open .main {
      display: none;
    }
    .top,
    .row {
      padding-inline: 14px;
    }
    .capture {
      width: 100%;
    }
    .node {
      padding-inline: 14px;
      border-left: 0;
    }
  }
</style>
