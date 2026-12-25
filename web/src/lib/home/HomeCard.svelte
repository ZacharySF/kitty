<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "../Icon.svelte";

  /**
   * A card on home: a band of its colour as dots, its name (the way into its page) with one short word on the right,
   * and what it shows, with what went wrong under it. Every card has the same frame, as large as it was made on the board.
   */
  let { card, note = "", error = "", onopen, children }: { card: { label: string; tone: readonly [number, number] }; note?: string; error?: string; onopen: () => void; children: Snippet } = $props();
</script>

<article class="home-card pane" aria-label={card.label} style:--tone={`var(--tile-${card.tone[0]})`} style:--tone-2={`var(--tile-${card.tone[1]})`}>
  <div class="band" aria-hidden="true"></div>
  <header>
    <h2><button type="button" onclick={onopen}>{card.label}<Icon name="arrow" size={15} /></button></h2>
    {#if note}<span>{note}</span>{/if}
  </header>
  <div class="body">
    {@render children()}
    {#if error}<p class="muted" role="alert">{error}</p>{/if}
  </div>
</article>

<style>
  .home-card {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: var(--card-least, 236px);
    overflow: hidden;
  }
  @media (max-width: 760px) {
    .home-card {
      min-height: 0;
    }
  }
  .band {
    flex: none;
    margin: 1px 1px 0;
    border-radius: calc(var(--r-panel) - 1px) calc(var(--r-panel) - 1px) 0 0;
  }
  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 16px 0;
  }
  h2 {
    margin: 0;
  }
  h2 button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    background: none;
    font: inherit;
    letter-spacing: inherit;
  }
  h2 :global(svg) {
    color: var(--muted);
    opacity: 0;
    transition: opacity var(--motion-ms, 140ms) ease, translate var(--motion-ms, 140ms) ease;
    translate: -4px 0;
  }
  .home-card:hover h2 :global(svg),
  h2 button:focus-visible :global(svg) {
    opacity: 1;
    translate: 0;
  }
  header span {
    color: var(--muted);
    font-size: var(--fs-label);
    white-space: nowrap;
  }
  .body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    padding: 10px 16px 14px;
  }
  /* What the cards share: rows of a title and a short word, one figure, one line when there is nothing. */
  .body > :global(p) {
    margin: 0;
  }
  .body :global(ul) {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .body :global(li) {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
  }
  .body :global(li + li) {
    border-top: 1px solid var(--hairline);
  }
  .body :global(li > .name) {
    flex: 1;
    min-width: 0;
    padding: 0;
    overflow: hidden;
    background: none;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .body :global(li > button.name:hover) {
    color: var(--accent);
  }
  .body :global(small) {
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .body :global(.figure) {
    font-size: 40px;
  }
  .body :global(.foot) {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: auto;
  }
</style>
