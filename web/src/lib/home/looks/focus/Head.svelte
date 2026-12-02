<script lang="ts">
  import type { Snippet } from "svelte";
  import Glyph from "./Glyph.svelte";
  import type { View } from "../../../workspace";

  /**
   * A Focus look's title row: the phase's glyph on a circle of the widget's colour, "Focus"
   * as the way into Study (on a tile its button covers the whole tile; the look's own
   * controls sit above it), `meta` at the right and then `tail`, the look's own controls.
   */
  let { id, glyph = "timer", onview, meta, tail }: {
    id: string;
    glyph?: "timer" | "cup";
    onview?: (view: View) => unknown;
    meta?: Snippet;
    tail?: Snippet;
  } = $props();
</script>

<header class="head">
  <span class="emblem"><Glyph name={glyph} size={15} /></span>
  <h3 {id}>
    {#if onview}<button type="button" class="open" title="Open study" onclick={() => onview("study")}>Focus</button>
    {:else}Focus{/if}
  </h3>
  {#if meta}<span class="meta">{@render meta()}</span>{/if}
  {#if tail}<span class="tail">{@render tail()}</span>{/if}
</header>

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
    color: var(--tile-title-ink);
    font: var(--tile-title-font);
  }
  .open {
    min-height: 24px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  /* The whole tile presses the title; the look's controls sit above this. */
  .open::after {
    content: "";
    position: absolute;
    inset: calc(var(--tile-pad) * -1);
    border-radius: var(--tile-radius);
  }
  .meta {
    margin-left: auto;
    overflow: hidden;
    color: var(--tile-muted);
    font: 500 var(--fs-label) / 1.2 var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tail {
    flex: none;
    display: flex;
    gap: 6px;
    margin-left: auto;
  }
  .meta + .tail {
    margin-left: 0;
  }
</style>
