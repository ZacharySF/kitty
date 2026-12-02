<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "../../../Icon.svelte";

  /**
   * An Applications or Agent session look's title row: `icon` on a circle of the widget's
   * colour, the title (with `onopen`, the way into its page; on a tile its button covers the
   * whole tile, and the look's own controls sit above it), then `meta` at the right.
   * `quiet` keeps the title for assistive tech and the keyboard only, for a look that
   * leads with its figure; the tile then shows the title's focus ring.
   */
  let { id, title, icon = "", opens = "", onopen, quiet = false, meta }: {
    id: string;
    title: string;
    icon?: string;
    /** What `onopen` opens, for its tooltip. */
    opens?: string;
    onopen?: () => unknown;
    quiet?: boolean;
    meta?: Snippet;
  } = $props();
</script>

<header class="head" class:quiet>
  {#if icon && !quiet}<span class="emblem"><Icon name={icon} size={15} /></span>{/if}
  <h3 {id}>
    {#if onopen}<button type="button" class="open" title={`Open ${opens}`} onclick={onopen}>{title}</button>
    {:else}{title}{/if}
  </h3>
  {#if meta && !quiet}<span class="meta">{@render meta()}</span>{/if}
</header>

<style>
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    min-height: 28px;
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
  h3:has(.open) {
    overflow: visible;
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
    flex: none;
    max-width: 60%;
    overflow: hidden;
    color: var(--tile-muted);
    font: 500 var(--fs-label) / 1.2 var(--font-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Quiet: the title stays in the outline (and its button in the Tab order), one pixel
     square; the press still covers the tile, which wears the focus ring. */
  .quiet {
    min-height: 0;
  }
  .head.quiet h3 {
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    white-space: nowrap;
  }
  .quiet .open {
    min-height: 0;
  }
  .quiet .open:focus-visible {
    outline: none;
  }
  .quiet .open:focus-visible::after {
    outline: var(--focus-ring-width) solid var(--focus-ring-color);
    outline-offset: calc(var(--focus-ring-width) * -1);
  }
</style>
