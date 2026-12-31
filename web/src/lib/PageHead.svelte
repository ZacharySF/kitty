<script lang="ts">
  import Icon from "./Icon.svelte";
  import type { Place, PlaceTab } from "./places";
  import OverflowMenu, { type OverflowItem } from "./ui/OverflowMenu.svelte";
  import StatusDot from "./ui/StatusDot.svelte";
  import type { PageHeadParts, SaveStatus, WorkspaceTrail } from "./workspaceContext.svelte";
  import type { AnyView } from "./workspace";

  /**
   * The one header every page has: its name (or the path to what is open in it), which brings the sidebar, its tabs, the page's
   * own controls, a ⋯ menu for the rarer things, and Rika. The tabs are the place's pages; a place with one page shows the
   * page's own.
   */
  let { view, place, title, trail, status, head, counts = {}, onview, onpanel, onrika }: {
    view: AnyView;
    place: Place | null;
    title: string;
    trail: WorkspaceTrail;
    status: SaveStatus | null;
    head: PageHeadParts;
    /** How many things a tab of the place holds, by view. */
    counts?: Partial<Record<string, number>>;
    onview: (view: AnyView) => void;
    /** The page's name was pressed, `byKey` or with a pointer; absent where there is no sidebar. */
    onpanel?: (byKey: boolean) => void;
    onrika?: () => void;
  } = $props();

  const nodes = $derived(trail.section === view ? trail.nodes : []);
  /** One of the place's quieter pages: its header leads back to the place. */
  const quiet = $derived(place?.more.find((tab) => tab.view === view) ?? null);
  const placeTabs = $derived(place && place.tabs.length > 1 ? place.tabs : []);
  const menu = $derived.by<OverflowItem[]>(() => {
    const more = (place?.more ?? []).filter((tab) => tab.view !== view).map((tab: PlaceTab) => ({ label: tab.label, onselect: () => onview(tab.view) }));
    return head.menu.length && more.length ? [...head.menu, { separator: true }, ...more] : [...head.menu, ...more];
  });
</script>

{#snippet name(label: string, cut = false)}
  <h1 title={cut ? label : undefined}>{#if onpanel}<button type="button" class="open" data-calls-sidebar onclick={(event) => onpanel(!event.detail)}>{label}</button>{:else}{label}{/if}</h1>
{/snippet}

<header class="page-head">
  <div class="where">
    {#if head.list?.toggle}
      {@const does = `${head.list.folded ? "Show" : "Hide"} the list of ${head.list.label}`}
      <button type="button" class="icon-button" aria-label={does} aria-keyshortcuts="]" title={`${does} · ]`} onclick={head.list.toggle}><Icon name={head.list.folded ? "sidebar-open" : "sidebar-close"} size={16} /></button>
    {/if}
    {#if quiet && place}
      <button type="button" class="crumb" onclick={() => onview(place.tabs[0].view)}>{place.label}</button><span class="slash" aria-hidden="true">/</span>{@render name(quiet.label)}
    {:else if nodes.length}
      <button type="button" class="crumb" onclick={() => trail.root?.()}>{title}</button>
      {#each nodes as node, index (index)}
        <span class="slash" aria-hidden="true">/</span>
        {#if node.onclick && index < nodes.length - 1}<button type="button" class="crumb" onclick={node.onclick}>{node.label}</button>
        {:else}{@render name(node.label, true)}{/if}
      {/each}
    {:else if head.list?.folded && head.list.open}
      <button type="button" class="crumb" data-calls-sidebar onclick={(event) => (onpanel ? onpanel(!event.detail) : head.list?.toggle?.())}>{title}</button><span class="slash" aria-hidden="true">/</span>
      <h1><button type="button" class="open" title={head.list.open} onclick={head.list.toggle}>{head.list.open}</button></h1>
    {:else}{@render name(title)}{/if}
    {#if status && status.state !== "saved"}<StatusDot state={status.state} detail={status.detail} />{/if}
  </div>
  {#if placeTabs.length && !quiet && !nodes.length}
    <nav class="page-tabs" aria-label={`${title} pages`} data-page-tabs>
      {#each placeTabs as tab (tab.view)}
        <button type="button" class="tab choice" aria-current={tab.view === view ? "page" : undefined} onclick={() => onview(tab.view)}>{tab.label}{#if counts[tab.view]}<small>{counts[tab.view]}</small>{/if}</button>
      {/each}
    </nav>
  {:else if head.tabs && !nodes.length}
    <nav class="page-tabs" aria-label={head.tabs.label} data-page-tabs>
      {#each head.tabs.items as tab (tab.id)}
        <button type="button" class="tab choice" aria-current={tab.id === head.tabs.current ? "page" : undefined} onclick={() => head.tabs?.select(tab.id)}>{tab.label}</button>
      {/each}
    </nav>
  {/if}
  <div class="tools">
    {#if head.actions}{@render head.actions()}{/if}
    {#if menu.length}<OverflowMenu items={menu} label="More" />{/if}
    {#if onrika}<button type="button" class="icon-button" data-ask-rika aria-label="Ask Rika" title="Ask Rika about this · Ctrl R" onclick={onrika}><Icon name="actor-rika" /></button>{/if}
  </div>
</header>

<style>
  .page-head {
    display: flex;
    align-items: center;
    flex: none;
    gap: 6px 22px;
    min-height: 52px;
    padding: 8px 12px 8px var(--page-x);
    border-bottom: 1px solid var(--hairline);
  }
  .where {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  h1 {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .crumb {
    flex: none;
    padding: 4px 0;
    background: none;
    color: var(--muted);
    font: 600 var(--fs-title) / 1.25 var(--font-ui);
    letter-spacing: -0.01em;
  }
  .crumb:hover {
    color: var(--ink);
  }
  .open {
    max-width: 100%;
    padding: 4px 0;
    overflow: hidden;
    background: none;
    font: inherit;
    letter-spacing: inherit;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .where > .icon-button {
    flex: none;
    margin-left: -8px;
  }
  .slash {
    color: var(--subtle);
  }
  .page-tabs {
    --chosen: var(--wash);
    display: flex;
    gap: 2px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tab {
    flex: none;
    height: 32px;
    padding: 0 11px;
    border-radius: var(--r-control);
    background: none;
    color: var(--muted);
    font: 500 var(--fs-control) / 1 var(--font-ui);
  }
  .tab:hover {
    color: var(--ink);
  }
  /* The row scrolls sideways, so a ring outside it would be cut. */
  .tab:focus-visible {
    outline-offset: -2px;
  }
  .tab small {
    margin-left: 6px;
    color: var(--subtle);
    font-size: var(--fs-chrome);
    font-variant-numeric: tabular-nums;
  }
  .tools {
    display: flex;
    align-items: center;
    flex: none;
    gap: 6px;
    margin-left: auto;
  }
  @media (max-width: 760px) {
    .page-head {
      flex-wrap: wrap;
      padding-inline: 14px 8px;
    }
    .where {
      flex: 1 1 0;
    }
    .page-tabs {
      order: 1;
      flex-basis: 100%;
    }
  }
</style>
