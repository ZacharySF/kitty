<script lang="ts">
  /** Today's date huge, the month and weekday beside it (or, `stacked`, the weekday above it), as an iOS calendar tile. */
  let { today, stacked = false }: { today: number; stacked?: boolean } = $props();
  const at = $derived(new Date(today));
</script>

<p class="date" class:stacked>
  {#if stacked}<span class="weekday">{at.toLocaleDateString([], { weekday: "short" })}</span>{/if}
  <span class="number">{at.getDate()}</span>
  {#if !stacked}
    <span class="month"><b>{at.toLocaleDateString([], { month: "short" })}</b><small>{at.toLocaleDateString([], { weekday: "short" })}</small></span>
  {/if}
</p>

<style>
  .date {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0;
    color: var(--tile-ink, var(--ink));
  }
  .number {
    color: var(--tile-accent-ink, var(--accent));
    font-family: var(--tile-number-font, var(--font-code));
    font-weight: var(--tile-number-weight, 600);
    letter-spacing: var(--tile-number-tracking, -0.04em);
    font-size: 76px;
    line-height: 0.85;
    font-variant-numeric: tabular-nums;
  }
  .month {
    display: grid;
    gap: 2px;
  }
  .month b {
    font-size: 22px;
    font-weight: 600;
  }
  .month small,
  .weekday {
    color: var(--tile-muted, var(--muted));
    font-size: 15px;
  }
  .stacked {
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
  }
  .stacked .weekday {
    color: var(--tile-accent-ink, var(--accent));
    font-weight: 600;
  }
  .stacked .number {
    color: var(--tile-ink, var(--ink));
    font-size: 64px;
  }
</style>
