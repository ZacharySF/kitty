<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "../../../Icon.svelte";

  /**
   * The frame every Goals and Flashcards look draws in: the widget's region under a title row
   * (its emblem on a circle of the widget's colour, the title, `meta` at the right). The title is
   * the way into the widget's page and the whole tile presses it.
   */
  let { id, title, icon, opens, onopen, meta, children }: {
    id: string;
    /** The region's name: "Goals". */
    title: string;
    icon: string;
    /** What the tile opens, for its tooltip: "goals" reads "Open goals". */
    opens: string;
    onopen: () => unknown;
    meta?: Snippet;
    children: Snippet;
  } = $props();
</script>

<section class="home-widget look" aria-labelledby={id}>
  <header class="head">
    <span class="emblem" aria-hidden="true"><Icon name={icon} size={15} /></span>
    <h3 {id}><button type="button" class="open" title={`Open ${opens}`} onclick={onopen}>{title}</button></h3>
    {#if meta}<span class="meta">{@render meta()}</span>{/if}
  </header>
  {@render children()}
</section>

<style>
  .look {
    position: relative;
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    min-height: 0;
    container: look / inline-size;
    color: var(--tile-ink);
    font-family: var(--font-ui);
  }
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
    min-width: 0;
    margin: 0;
    color: var(--tile-title-ink);
    font: var(--tile-title-font);
  }
  .open {
    max-width: 100%;
    min-height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--r-item);
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  /* The whole tile presses the title. */
  .open::after {
    content: "";
    position: absolute;
    z-index: 1;
    inset: calc(var(--tile-pad) * -1);
    border-radius: var(--tile-radius);
  }
  .meta {
    margin-left: auto;
    color: var(--tile-muted);
    font: 600 var(--fs-label) / 1.2 var(--font-ui);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
