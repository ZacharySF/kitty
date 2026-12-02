<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * The frame every clock and week look draws in: the widget's region, labelled by its
   * heading. `onopen` makes the title the way into the widget's page and, on a tile, the whole
   * surface presses it; `quiet` keeps the title for assistive technology only (a clock face
   * says what it is). `tail` sits at the right of the title row.
   */
  let { id, title, quiet = false, opens = "", onopen, tail, children }: {
    id: string;
    title: string;
    quiet?: boolean;
    /** What `onopen` opens, for its tooltip: "calendar" reads "Open calendar". */
    opens?: string;
    onopen?: () => unknown;
    tail?: Snippet;
    children: Snippet;
  } = $props();
</script>

<section class="home-widget look" aria-labelledby={id}>
  <header class:quiet>
    <h3 {id}>
      {#if onopen}<button type="button" class="open" title={`Open ${opens}`} onclick={onopen}>{title}<svg viewBox="0 0 8 12" width="7" height="11" aria-hidden="true"><path d="M1.5 1.5 6 6l-4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg></button>
      {:else}{title}{/if}
    </h3>
    {#if tail}<span class="tail">{@render tail()}</span>{/if}
  </header>
  <div class="body look-body">{@render children()}</div>
</section>

<style>
  .look {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    color: var(--tile-ink);
    container-type: inline-size;
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 28px;
    padding-bottom: 10px;
  }
  /* Read out, not shown: the region keeps its name. */
  header.quiet {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  h3 {
    margin: 0;
    min-width: 0;
    color: var(--tile-title-ink);
    font: var(--tile-title-font);
  }
  .open {
    display: inline-flex;
    align-items: center;
    gap: 0.4em;
    min-height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--r-item);
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    cursor: pointer;
  }
  .open svg {
    flex: none;
    opacity: 0.7;
  }
  .open:hover svg {
    opacity: 1;
  }
  /* On a tile the whole surface presses the title. */
  .open::after {
    content: "";
    position: absolute;
    inset: calc(var(--tile-pad, 0px) * -1);
    border-radius: var(--tile-radius, 0);
  }
  .tail {
    margin-left: auto;
    flex: none;
    color: var(--tile-muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  .body {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  /* A look's own lists and paragraphs take the tile's ink, not the page's grey (any rule of the look's own wins). */
  :global(:where(.look-body) :where(p, ol, ul)) {
    margin: 0;
    padding: 0;
    color: inherit;
    list-style: none;
  }
</style>
