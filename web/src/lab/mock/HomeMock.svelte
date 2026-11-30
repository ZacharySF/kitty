<script lang="ts">
  import type { Snippet } from "svelte";
  import RikaPanel from "./RikaPanel.svelte";
  import Tile from "./Tile.svelte";

  /**
   * Home, static: Home.svelte's grid (Rika's column left, between two widget columns or
   * right, or none) with tiles from Tile.svelte. `rika` replaces the panel's content;
   * `children` draws over home (an edit bar, drop zones, a floating window).
   */
  let {
    side = "left",
    columns,
    tones = {},
    editing = false,
    body = "brief",
    rikaWidth = 420,
    tileHeight = 210,
    rika,
    children,
  }: {
    side?: "left" | "middle" | "right" | "none";
    columns: string[][];
    tones?: Record<string, string>;
    editing?: boolean;
    body?: "brief" | "chat" | "templates";
    rikaWidth?: number;
    tileHeight?: number;
    rika?: Snippet;
    children?: Snippet;
  } = $props();
  const middle = $derived(side === "middle" && columns.length === 2);
  const at = $derived(middle ? "middle" : side === "middle" ? "left" : side);
  const tracks = $derived(
    at === "none" ? "minmax(0, 1fr)"
      : at === "left" ? `${rikaWidth}px minmax(0, 1fr)`
        : at === "right" ? `minmax(0, 1fr) ${rikaWidth}px`
          : `minmax(0, 1fr) ${rikaWidth}px minmax(0, 1fr)`,
  );
  const paned = $derived(Object.keys(tones).length > 0);
</script>

{#snippet column(items: string[])}
  <div class="column" class:paned>
    {#each items as widget (widget)}<Tile {widget} tone={tones[widget] ?? null} {editing} />{/each}
  </div>
{/snippet}

{#snippet panel()}
  <div class="rika">
    {#if rika}{@render rika()}{:else}<RikaPanel {body} {editing} />{/if}
  </div>
{/snippet}

<div class="home" class:paned class:editing style:grid-template-columns={tracks} style:--tile-h={`${tileHeight}px`}>
  {#if middle}
    {@render column(columns[0])}
    {@render panel()}
    {@render column(columns[1])}
  {:else}
    {#if at === "left"}{@render panel()}{/if}
    <div class="board" style:grid-template-columns={`repeat(${columns.length}, minmax(0, 1fr))`}>
      {#each columns as items, index (index)}{@render column(items)}{/each}
    </div>
    {#if at === "right"}{@render panel()}{/if}
  {/if}
  {@render children?.()}
</div>

<style>
  .home {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    gap: 48px;
    padding: 12px 26px 0;
  }
  .home.paned {
    gap: 28px;
  }
  .board {
    display: grid;
    align-content: start;
    gap: 20px 48px;
    min-width: 0;
    overflow: hidden;
  }
  .paned .board {
    gap: 20px;
  }
  .column {
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-content: flex-start;
    gap: 28px;
    overflow: hidden;
  }
  .column.paned {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 20px;
  }
  .editing .column {
    padding-bottom: 96px;
  }
  .rika {
    min-width: 0;
    min-height: 0;
    padding-bottom: 18px;
  }
</style>
