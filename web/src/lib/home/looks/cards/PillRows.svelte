<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import Frame from "../goals/Frame.svelte";
  import type { WidgetLookProps } from "../types";
  import { loadCards } from "./load.svelte";
  import { caughtUp, topDecks } from "./view";

  /**
   * Flashcards as pill rows in the widget's one colour. Small: the count due over a Review pill.
   * Medium and up: a pill per deck with its count due and a round play mark (a check once the
   * deck is done).
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadCards(() => revision);
  const stats = $derived(data.overview?.stats);
  const decks = $derived(topDecks(data.overview?.decks ?? []));
  const done = $derived(!!stats && caughtUp(stats));
</script>

{#snippet play()}
  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor" /></svg>
{/snippet}

<Frame {id} title="Flashcards" icon="flashcards" opens="flashcards" onopen={() => onview?.("flashcards")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if stats}
    <div class="sum" class:solo={!decks.length}>
      <span class="count"><b>{stats.due}</b><span>due</span></span>
      <!-- The tile itself opens Flashcards, where the review starts; the pill only shows it. -->
      <span class="pod action" aria-hidden="true">
        <span class="glyph"><Icon name="flashcards" size={18} /></span>
        <span class="word">{done ? "Caught up" : "Review"}</span>
        <span class="round" class:done>{#if done}<Icon name="check" size={15} />{:else}{@render play()}{/if}</span>
      </span>
    </div>
    {#if decks.length}
      <ul class="rows">
        {#each decks as deck (deck.id)}
          <li class="pod">
            <span class="glyph" aria-hidden="true"><Icon name="flashcards" size={18} /></span>
            <span class="name">{deck.name}</span>
            <span class="due">{deck.due ? `${deck.due} due` : "Done"}</span>
            <span class="round" class:done={!deck.due} aria-hidden="true">{#if deck.due}{@render play()}{:else}<Icon name="check" size={15} />{/if}</span>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</Frame>

<style>
  .note {
    margin: auto 0;
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  /* Small: the count over a Review pill. */
  .sum {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 10px;
  }
  .count {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin: 4px 6px 0;
  }
  .count b {
    font-family: var(--tile-number-font);
    font-size: clamp(38px, 17cqi, 46px);
    font-weight: var(--tile-number-weight);
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .count span {
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  .pod {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 42px;
    padding: 0 6px 0 12px;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .glyph {
    flex: none;
    display: grid;
    color: var(--tile-accent-ink);
  }
  .word,
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 600 var(--fs-subheading) / 1.25 var(--font-ui);
  }
  .due {
    flex: none;
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .round {
    flex: none;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .round.done {
    background: var(--tile-well-hi);
    color: var(--tile-ink);
  }
  .rows {
    display: none;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* Medium: a pill per deck. */
  @container look (min-width: 250px) {
    .sum:not(.solo) {
      display: none;
    }
    .rows {
      flex: 1;
      display: grid;
      align-content: center;
    }
  }
</style>
