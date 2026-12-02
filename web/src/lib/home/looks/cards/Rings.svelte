<script lang="ts">
  import Icon from "../../../Icon.svelte";
  import Frame from "../goals/Frame.svelte";
  import Ring from "../goals/Ring.svelte";
  import type { WidgetLookProps } from "../types";
  import { loadCards } from "./load.svelte";
  import { caughtUp, dueTomorrow, minutesLeft, queueParts, queueTotal } from "./view";

  /**
   * Flashcards as a StandBy ring: today's queue split around it (learning, review, new), the
   * count due inside. Medium and up: the parts listed beside it with the minutes they take.
   * Caught up: a full ring with a check, and what is due tomorrow.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const data = loadCards(() => revision, { memory: true });
  const stats = $derived(data.overview?.stats);
  const parts = $derived(stats ? queueParts(stats) : []);
  const total = $derived(stats ? queueTotal(stats) : 0);
  const done = $derived(!!stats && caughtUp(stats));
  const minutes = $derived(stats ? minutesLeft(stats, data.memory) : null);
  const tomorrow = $derived(dueTomorrow(data.memory));
</script>

<Frame {id} title="Flashcards" icon="flashcards" opens="flashcards" onopen={() => onview?.("flashcards")}>
  {#if data.error}<p class="note" role="alert">{data.error}</p>
  {:else if stats}
    <div class="split">
      <div class="dial">
        {#if done}
          <Ring stroke={10} parts={[{ value: 100, tone: "var(--success)" }]}><span class="check"><Icon name="check" size={30} /></span></Ring>
        {:else}
          <Ring stroke={10} gap={3} parts={parts.map((part) => ({ value: (part.n / total) * 100, tone: part.tone }))}>
            <b class="count">{stats.due}</b><span class="unit">due</span>
          </Ring>
        {/if}
      </div>
      <div class="side">
        {#if done}
          <b class="state">Caught up</b>
          {#if tomorrow !== null}<span class="muted">{tomorrow} due tomorrow</span>{/if}
        {:else}
          <ul class="legend">
            {#each parts as part (part.key)}<li><i style:background={part.tone}></i><span>{part.label}</span><b>{part.n}</b></li>{/each}
          </ul>
          {#if minutes !== null}<span class="muted">≈ {minutes} min</span>{/if}
        {/if}
      </div>
    </div>
  {/if}
</Frame>

<style>
  .note {
    margin: auto 0;
    color: var(--tile-muted);
    font-size: var(--fs-subheading);
  }
  .split {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
  }
  /* Small: the ring alone. */
  .dial {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    --ring: clamp(88px, 40cqi, 112px);
  }
  .count {
    color: var(--tile-ink);
    font-family: var(--tile-number-font);
    font-size: calc(var(--ring) * 0.27);
    font-weight: 700;
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .unit,
  .muted {
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .unit {
    margin-top: 2px;
  }
  .check {
    display: grid;
    color: color-mix(in oklab, var(--success) 70%, var(--tile-ink));
  }
  /* Small keeps the parts for the ear only. */
  .side {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .state {
    font: 700 17px / 1.2 var(--font-ui);
  }
  .legend {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--fs-subheading);
  }
  .legend i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .legend b {
    margin-left: auto;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  /* Medium: the parts beside the ring. */
  @container look (min-width: 250px) {
    .split {
      justify-content: flex-start;
    }
    .dial {
      --ring: clamp(96px, 30cqi, 120px);
    }
    .side {
      position: static;
      flex: 1;
      display: grid;
      gap: 8px;
      min-width: 0;
      max-width: 240px;
      width: auto;
      height: auto;
      overflow: visible;
      clip-path: none;
      white-space: normal;
    }
  }
</style>
