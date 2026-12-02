<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import Frame from "../goals/Frame.svelte";
  import type { WidgetLookProps } from "../types";
  import { loadCards } from "./load.svelte";
  import { caughtUp, deckTone, topDecks } from "./view";

  /**
   * Flashcards as smart-home tiles: each deck a tile tinted while it has cards due, beside a tall
   * pill with the count due (a check once caught up). Small: the count over a Review pill.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadCards(() => revision);
  const stats = $derived(data.overview?.stats);
  const decks = $derived(topDecks(data.overview?.decks ?? []));
  const done = $derived(!!stats && caughtUp(stats));
</script>

{#snippet caught()}<span class="tail">Caught up</span>{/snippet}

{#snippet play()}
  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor" /></svg>
{/snippet}

<Frame {id} title="Flashcards" icon="flashcards" opens="flashcards" onopen={() => onview?.("flashcards")} meta={done ? caught : undefined}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if stats}
    <div class="row">
      <div class="lead">
        <span class="count"><b>{stats.due}</b> <span class="unit">due</span></span>
      </div>
      {#if decks.length}
        <ul class="decks">
          {#each decks as deck, index (deck.id)}
            <li class:on={deck.due > 0} style:--tone={deckTone(index)}>
              <b>{deck.due}</b>
              <span class="name">{deck.name}</span>
            </li>
          {/each}
        </ul>
      {/if}
      <!-- The tile itself opens Flashcards, where the review starts; the pill only shows it. -->
      <span class="pod" class:off={done} aria-hidden="true">
        {#if done}<Icon name="check" size={22} />{:else}{@render play()}<b class="tall">{stats.due}</b><span class="word">Review</span>{/if}
      </span>
    </div>
  {/if}
</Frame>

<style>
  .note {
    margin: auto 0;
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  .tail {
    color: color-mix(in oklab, var(--success) 70%, var(--tile-ink));
  }
  /* Small: the count over a wide Review pill. */
  .row {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .lead {
    display: flex;
  }
  .count b {
    font-family: var(--tile-number-font);
    font-size: clamp(40px, 17cqi, 48px);
    font-weight: var(--tile-number-weight);
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .unit {
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  .decks {
    display: none;
  }
  .pod {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 38px;
    margin-top: auto;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
    font: 600 var(--fs-subheading) var(--font-ui);
  }
  .pod.off {
    background: color-mix(in srgb, var(--success) 26%, var(--tile-well));
    color: color-mix(in oklab, var(--success) 70%, var(--tile-ink));
  }
  .tall {
    display: none;
  }
  /* Medium: the deck tiles and a tall pill with the count due. */
  @container look (min-width: 300px) {
    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 60px;
    }
    .lead {
      display: none;
    }
    .decks {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .decks li {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
      min-height: 80px;
      padding: 10px;
      border-radius: var(--tile-inner-radius);
      background: var(--tile-well);
    }
    .decks li.on {
      background: color-mix(in srgb, var(--tone) 34%, var(--tile-well));
    }
    .decks b {
      font: 700 20px / 1 var(--font-ui);
      font-variant-numeric: tabular-nums;
    }
    .decks li:not(.on) b {
      color: var(--tile-muted);
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font: 600 var(--fs-label) / 1.2 var(--font-ui);
    }
    .pod {
      flex-direction: column;
      gap: 4px;
      height: auto;
      margin: 0;
      border-radius: 32px;
    }
    .tall {
      display: block;
      font-size: 17px;
      font-variant-numeric: tabular-nums;
    }
    .word {
      display: none;
    }
    /* A row without decks keeps the count. */
    .row:not(:has(.decks)) .lead {
      display: flex;
    }
  }
</style>
