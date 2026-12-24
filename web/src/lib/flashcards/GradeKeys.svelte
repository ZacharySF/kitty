<script lang="ts" module>
  /** A key held down on the keyboard: a grade 1–4, or Space. */
  export type HeldKey = number | "space" | null;
</script>

<script lang="ts">
  import { GRADES, interval } from "./grades";

  /** Under the card: Space to see the answer, then the four grades with when each brings the card back. */
  let { revealed, intervals, held = null, ongrade, onspace }: {
    revealed: boolean;
    intervals: { rating: number; seconds: number }[];
    held?: HeldKey;
    ongrade: (rating: number) => void;
    onspace: () => void;
  } = $props();
</script>

<div class="keys" role="group" aria-label="Grade">
  {#if revealed}
    {#each GRADES as grade, index (grade.n)}
      <button type="button" class="choice" class:on={held === grade.n || (held === "space" && grade.n === 3)} style:--chosen={`color-mix(in srgb, ${grade.color} 18%, transparent)`} onclick={() => ongrade(grade.n)}>
        <span class="name">{grade.label}<kbd>{grade.n}</kbd></span>
        <small>{intervals[index] ? interval(intervals[index].seconds) : ""}</small>
      </button>
    {/each}
  {:else}
    <button type="button" class="choice show" class:on={held === "space"} onclick={onspace}><span class="name">Show answer<kbd>Space</kbd></span></button>
  {/if}
</div>

<style>
  .keys {
    display: flex;
    justify-content: center;
    gap: 6px;
    width: 100%;
    height: 56px;
  }
  button {
    display: grid;
    flex: 0 1 132px;
    align-content: center;
    justify-items: center;
    gap: 3px;
    min-width: 0;
    padding: 0 8px;
    overflow: hidden;
    border-radius: var(--r-control);
    background: none;
  }
  .show {
    flex-basis: 220px;
  }
  .name {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font: 500 var(--fs-heading) / 1.2 var(--font-ui);
  }
  small {
    color: var(--muted);
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 480px) {
    .keys:has(button + button) kbd {
      display: none;
    }
  }
</style>
