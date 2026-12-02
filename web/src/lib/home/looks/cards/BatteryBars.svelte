<script lang="ts">
  import Frame from "../goals/Frame.svelte";
  import type { WidgetLookProps } from "../types";
  import { loadCards } from "./load.svelte";
  import { caughtUp, dueTomorrow, minutesLeft, queueParts } from "./view";

  /**
   * Flashcards as a battery bar (the owner's pick): the count due, bold, over today's queue as
   * one segmented bar (learning, review, new). Medium and up name the parts and the minutes they
   * take. Caught up: a full bar and what is due tomorrow.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadCards(() => revision, { memory: true });
  const stats = $derived(data.overview?.stats);
  const parts = $derived(stats ? queueParts(stats) : []);
  const done = $derived(!!stats && caughtUp(stats));
  const minutes = $derived(stats ? minutesLeft(stats, data.memory) : null);
  const tomorrow = $derived(dueTomorrow(data.memory));
</script>

<Frame {id} title="Flashcards" icon="flashcards" opens="flashcards" onopen={() => onview?.("flashcards")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if stats}
    <div class="stack">
      {#if done}<b class="state">Caught up</b>
      {:else}<span class="count"><b>{stats.due}</b><span>due</span></span>{/if}
      <span class="bar" aria-hidden="true">
        {#if done}<i class="full"></i>
        {:else}{#each parts as part (part.key)}<i style:flex={part.n} style:background={part.tone}></i>{/each}{/if}
      </span>
      {#if done}
        {#if tomorrow !== null}<span class="foot">{tomorrow} due tomorrow</span>{/if}
      {:else if parts.length}
        <span class="foot legend">
          {#each parts as part (part.key)}<span class="part"><i style:background={part.tone}></i><b>{part.n}</b> {part.label.toLowerCase()}</span>{/each}
          {#if minutes !== null}<span class="end">≈ {minutes} min</span>{/if}
        </span>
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
  .stack {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 10px;
  }
  .count {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  .count b {
    color: var(--tile-ink);
    font-family: var(--tile-number-font);
    font-size: clamp(36px, 14cqi, 56px);
    font-weight: var(--tile-number-weight);
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .count span,
  .foot {
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  .state {
    color: color-mix(in oklab, var(--success) 70%, var(--tile-ink));
    font: 700 19px / 1.1 var(--font-ui);
  }
  .bar {
    display: flex;
    gap: 3px;
    height: 12px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .bar i {
    min-width: 6px;
    border-radius: 3px;
  }
  .bar i:first-child {
    border-radius: 999px 3px 3px 999px;
  }
  .bar i:last-child {
    border-radius: 3px 999px 999px 3px;
  }
  .bar i:only-child {
    flex: 1;
    border-radius: 999px;
  }
  .bar i.full {
    background: var(--success);
  }
  /* Small: the count over the bar. */
  .legend {
    display: none;
  }
  /* Medium: a thicker bar, its parts named under it. */
  @container look (min-width: 250px) {
    .bar {
      height: 16px;
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 14px;
    }
    .part {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--tile-ink);
    }
    .part i {
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }
    .end {
      margin-left: auto;
    }
  }
  @container look (min-width: 540px) {
    .bar {
      height: 20px;
    }
  }
</style>
