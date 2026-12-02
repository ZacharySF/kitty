<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import Frame from "../goals/Frame.svelte";
  import type { WidgetLookProps } from "../types";
  import { loadCards } from "./load.svelte";
  import { caughtUp, dueTomorrow, minutesLeft, topDecks } from "./view";

  /**
   * Flashcards as the stack itself: two card edges peek above the top card, which carries the
   * count due as a clock-sized mono figure. Medium and up: the deck with most due and the minutes
   * the queue takes. Caught up: the stack is gone, a check and what is due tomorrow.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadCards(() => revision, { memory: true });
  const stats = $derived(data.overview?.stats);
  const done = $derived(!!stats && caughtUp(stats));
  const lead = $derived(topDecks(data.overview?.decks ?? []).find((deck) => deck.due > 0));
  const minutes = $derived(stats ? minutesLeft(stats, data.memory) : null);
  const tomorrow = $derived(dueTomorrow(data.memory));
</script>

<Frame {id} title="Flashcards" icon="flashcards" opens="flashcards" onopen={() => onview?.("flashcards")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if stats}
    <div class="stack" class:empty={done}>
      {#if done}
        <div class="card done">
          <span class="ok" aria-hidden="true"><Icon name="check" size={22} /></span>
          <span class="words"><b class="state">Caught up</b>{#if tomorrow !== null}<span class="muted">{tomorrow} due tomorrow</span>{/if}</span>
        </div>
      {:else}
        <div class="card">
          <span class="top">
            {#if lead}<span class="muted deck">{lead.name}</span>{/if}
            {#if minutes !== null}<span class="muted pace">≈ {minutes} min</span>{/if}
          </span>
          <span class="figure"><b class="due">{stats.due}</b><span class="muted">cards due</span></span>
        </div>
      {/if}
    </div>
  {/if}
</Frame>

<style>
  .note {
    margin: auto 0;
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  /* The stack: two card edges peek out above the top card (the card is see-through on glass,
     so they stop at its top edge). */
  .stack {
    position: relative;
    flex: 1;
    display: flex;
    padding-top: 10px;
    --tone: var(--tile-accent);
  }
  .stack::before,
  .stack::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: 10px;
    border-radius: 12px 12px 0 0;
    background: color-mix(in srgb, var(--tone) 16%, var(--tile-well));
    transform: scaleX(0.86);
  }
  .stack::after {
    top: 5px;
    height: 5px;
    background: color-mix(in srgb, var(--tone) 24%, var(--tile-well));
    transform: scaleX(0.93);
  }
  .stack.empty::before,
  .stack.empty::after {
    content: none;
  }
  .card {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
    padding: 12px 14px;
    border-radius: var(--tile-inner-radius);
    background: color-mix(in srgb, var(--tone) 32%, var(--tile-well));
  }
  .muted {
    color: color-mix(in srgb, var(--tile-ink) 80%, transparent);
    font-size: var(--fs-label);
  }
  /* Small: the figure alone on the card. */
  .top {
    display: none;
    justify-content: space-between;
    gap: 8px;
  }
  .deck {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pace {
    flex: none;
    margin-left: auto;
    font-variant-numeric: tabular-nums;
  }
  .figure {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: auto;
  }
  .due {
    font: 500 clamp(40px, 17cqi, 64px) / 1 var(--font-code);
    letter-spacing: -0.04em;
    font-variant-numeric: tabular-nums;
  }
  .card.done {
    flex-direction: row;
    align-items: center;
    justify-content: flex-start;
    gap: 14px;
    background: var(--tile-well);
  }
  .ok {
    flex: none;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--success);
    color: var(--tile-on-accent);
  }
  .words {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .state {
    font: 700 var(--fs-heading) / 1.3 var(--font-ui);
  }
  /* Medium: the deck with most due and the minutes over the figure, its caption beside it. */
  @container look (min-width: 250px) {
    .top {
      display: flex;
    }
    .figure {
      flex-direction: row;
      align-items: baseline;
      gap: 10px;
    }
    .figure .muted {
      font-size: var(--fs-subheading);
    }
  }
</style>
