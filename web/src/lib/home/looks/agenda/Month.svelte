<script lang="ts">
  import { monthCells } from "./time";

  /** This month as a small grid from Sunday, today filled, days gone by quiet. Decorative: the date beside it says the same. */
  let { today }: { today: number } = $props();
  const date = $derived(new Date(today).getDate());
  const cells = $derived(monthCells(today));
  /** Narrow weekday names from a Sunday (29 Nov 2026). */
  const heads = Array.from({ length: 7 }, (_, index) => new Date(2026, 10, 29 + index).toLocaleDateString([], { weekday: "narrow" }));
</script>

<div class="month" aria-hidden="true">
  {#each heads as head, index (index)}<span class="head">{head}</span>{/each}
  {#each cells as day, index (index)}
    <span class="day" class:today={day === date} class:gone={day > 0 && day < date} class:weekend={index % 7 === 0 || index % 7 === 6}>{day || ""}</span>
  {/each}
</div>

<style>
  .month {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    align-content: start;
    row-gap: 1px;
    min-width: 0;
    color: var(--tile-ink, var(--ink));
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  .head {
    padding-bottom: 3px;
    color: var(--tile-muted, var(--muted));
    font-weight: 600;
    font-size: 11px;
  }
  .day {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    margin: 0 auto;
    border-radius: 50%;
    font-weight: 500;
  }
  .day.gone,
  .day.weekend:not(.today) {
    color: var(--tile-muted, var(--muted));
  }
  .day.today {
    background: var(--tile-accent, var(--accent));
    color: var(--tile-on-accent, var(--solid-void));
    font-weight: 700;
  }
</style>
