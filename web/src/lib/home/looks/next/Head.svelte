<script lang="ts">
  import Icon from "../../../Icon.svelte";

  /**
   * An Up next look's title row: the widget's emblem on a circle of its colour, "Up next" (the
   * region's name), and `meta` (a count) at the right. `hidden` keeps the heading for the region's
   * name while the look draws no title.
   */
  let { id, meta = "", hidden = false }: { id: string; meta?: string; hidden?: boolean } = $props();
</script>

{#if hidden}
  <h3 class="sr-only" {id}>Up next</h3>
{:else}
  <header class="head">
    <span class="emblem"><Icon name="queue" size={15} /></span>
    <h3 {id}>Up next</h3>
    {#if meta}<span class="meta">{meta}</span>{/if}
  </header>
{/if}

<style>
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    min-width: 0;
  }
  .emblem {
    flex: none;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  h3 {
    margin: 0;
    min-width: 0;
    overflow: hidden;
    color: var(--tile-title-ink);
    font: var(--tile-title-font);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    margin-left: auto;
    color: var(--tile-muted);
    font: 600 var(--fs-label) / 1.2 var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
