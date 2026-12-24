<script lang="ts">
  import { dayLabel, type MemoryStats } from "./types";

  /** What is coming: the cards due on each of the next 30 days; what is overdue counts as today's. */
  let { forecast }: { forecast: MemoryStats["forecast"] } = $props();
  const counts = $derived(forecast.map((day) => day.review + day.learning));
  const most = $derived(Math.max(1, ...counts));
  const week = $derived(counts.slice(0, 7).reduce((sum, count) => sum + count, 0));
  let hover = $state(-1);
  const name = (index: number) => (index === 0 ? "Today" : index === 1 ? "Tomorrow" : dayLabel(forecast[index].day));
  const cards = (count: number) => `${count} ${count === 1 ? "card" : "cards"}`;
</script>

<section aria-label="Coming up">
  <header><h2>Coming up</h2><span>{hover < 0 ? `${cards(week)} this week` : `${name(hover)}: ${cards(counts[hover])}`}</span></header>
  <div class="chart" role="img" aria-label={`${cards(counts[0])} due today, ${cards(week)} in seven days`} onpointerleave={() => (hover = -1)}>
    {#each counts as count, index (index)}
      <span class="day" class:today={index === 0} title={`${name(index)}: ${cards(count)}`} role="presentation" onpointerenter={() => (hover = index)}>
        {#if count}<i style:height={`${(count / most) * 100}%`}></i>{/if}
      </span>
    {/each}
  </div>
  <div class="axis" aria-hidden="true"><span>Today</span><span>In 10 days</span><span>20</span><span>30</span></div>
</section>

<style>
  section {
    grid-template-rows: auto 1fr auto !important;
  }
  .chart {
    display: flex;
    align-items: stretch;
    gap: 3px;
    height: 190px;
    border-bottom: 1px solid var(--hairline);
  }
  .day {
    display: flex;
    flex: 1;
    align-items: flex-end;
  }
  .day:hover {
    background: var(--wash);
  }
  i {
    width: 100%;
    min-height: 3px;
    background: var(--accent);
    mask: var(--dither-half);
  }
  .today i,
  .day:hover i {
    mask: none;
  }
  .axis {
    display: flex;
    justify-content: space-between;
    margin-top: -10px;
    color: var(--subtle);
    font-size: var(--fs-chrome);
  }
</style>
