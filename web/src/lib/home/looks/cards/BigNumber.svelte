<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import Frame from "../goals/Frame.svelte";
  import type { WidgetLookProps } from "../types";
  import Spark from "./Spark.svelte";
  import { loadCards } from "./load.svelte";
  import { caughtUp, dueTomorrow, reviewedDays } from "./view";

  /**
   * Flashcards as a stock widget: the count due as one big figure beside a round review chip,
   * over a line of the cards reviewed on each of the last fourteen days. Medium and up: the
   * chip says Review and the line counts today's reviews. Caught up: what is due tomorrow.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadCards(() => revision, { memory: true });
  const stats = $derived(data.overview?.stats);
  const done = $derived(!!stats && caughtUp(stats));
  const days = $derived(reviewedDays(data.memory));
  const tomorrow = $derived(dueTomorrow(data.memory));
</script>

<Frame {id} title="Flashcards" icon="flashcards" opens="flashcards" onopen={() => onview?.("flashcards")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if stats}
    <div class="head">
      <span class="pair"><b class="num">{stats.due}</b><span class="cap">cards due</span></span>
      <!-- The tile itself opens Flashcards, where the review starts; the chip only shows it. -->
      <span class="chip" class:ok={done} aria-hidden="true">
        {#if done}<Icon name="check" size={16} />
        {:else}<svg viewBox="0 0 16 16" width="14" height="14"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor" /></svg><span class="word">Review</span>{/if}
      </span>
    </div>
    {#if days.length > 1}
      <div class="foot"><Spark values={days} height={40} tone="var(--tile-accent)" /></div>
    {/if}
    {#if done}
      {#if tomorrow !== null}<span class="cap last">{tomorrow} due tomorrow</span>{/if}
    {:else if days.length}
      <span class="cap last">{days[days.length - 1]} reviewed today</span>
    {/if}
  {/if}
</Frame>

<style>
  .note {
    margin: auto 0;
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  /* Small: the figure over its caption. */
  .pair {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .num {
    color: var(--tile-ink);
    font-family: var(--tile-number-font);
    font-size: clamp(36px, 16cqi, 48px);
    font-weight: var(--tile-number-weight);
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .cap {
    color: var(--tile-muted);
    font-size: var(--fs-label);
    line-height: 1.35;
  }
  .chip {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 34px;
    height: 34px;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
    font: 600 var(--fs-subheading) var(--font-ui);
  }
  .chip.ok {
    background: var(--success);
  }
  .word {
    display: none;
  }
  .foot {
    margin: auto -4px 0;
    padding-top: 10px;
  }
  .last {
    display: none;
    margin-top: 4px;
  }
  /* Medium: the caption beside the figure, the chip says Review, the line counts today. */
  @container look (min-width: 250px) {
    .pair {
      flex-direction: row;
      align-items: baseline;
      gap: 8px;
    }
    .pair .cap {
      font-size: var(--fs-subheading);
    }
    .chip:not(.ok) {
      width: auto;
      height: 40px;
      padding: 0 16px 0 13px;
    }
    .word {
      display: inline;
    }
    .last {
      display: block;
    }
  }
</style>
