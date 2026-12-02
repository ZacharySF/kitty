<script lang="ts">
  import type { Day } from "./notes";

  /** Notes taken each day of the last seven, as bars; today's is the widget's colour. Sized by `--week-h`. */
  let { week }: { week: Day[] } = $props();
  const peak = $derived(Math.max(1, ...week.map((day) => day.count)));
</script>

<ol class="week" aria-label="Notes this week">
  {#each week as day, index (day.date.getTime())}
    <li class:now={index === week.length - 1}>
      <i style:--h={day.count / peak} aria-hidden="true"></i>
      <b aria-hidden="true">{day.label}</b>
      <span class="sr-only">{day.date.toLocaleDateString([], { weekday: "long" })}: {day.count}</span>
    </li>
  {/each}
</ol>

<style>
  .week {
    display: flex;
    gap: var(--week-gap, 7px);
    height: var(--week-h, 76px);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    flex: none;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    gap: 5px;
    width: var(--week-bar, 14px);
    min-height: 0;
  }
  i {
    flex: 1 1 auto;
    width: 100%;
    border-radius: 5px;
    background: var(--tile-well-hi, color-mix(in srgb, var(--ink) 22%, transparent));
    transform-origin: bottom;
    transform: scaleY(max(var(--h), 0.07));
  }
  .now i {
    background: var(--tile-accent, var(--accent));
  }
  b {
    color: var(--tile-muted, var(--muted));
    font: 600 11px/1 var(--font-ui);
  }
  .now b {
    color: var(--tile-ink, var(--ink));
  }
</style>
