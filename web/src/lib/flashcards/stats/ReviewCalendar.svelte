<script lang="ts">
  import { dayLabel, type MemoryStats } from "./types";

  /** The review calendar: the last 26 weeks, a square for each day, Monday at the top. */
  let { days, streak }: { days: MemoryStats["heatmap"]; streak: number } = $props();
  const pad = $derived((new Date(`${days[0].day}T12:00:00`).getDay() + 6) % 7);
  const weeks = $derived(Math.ceil((days.length + pad) / 7));
  const most = $derived(Math.max(1, ...days.map((day) => day.reviews)));
  const cells = $derived(days.map((day, index) => ({
    ...day, week: Math.floor((index + pad) / 7) + 1, weekday: ((index + pad) % 7) + 1,
    level: day.reviews ? Math.min(3, Math.ceil((day.reviews / most) * 3)) : 0,
  })));
  const months = $derived(cells.filter((cell) => cell.weekday === 1)
    .map((cell) => ({ week: cell.week, label: new Date(`${cell.day}T12:00:00`).toLocaleDateString(undefined, { month: "short" }) }))
    .filter((month, index, all) => !index || month.label !== all[index - 1].label)
    // A month that starts in the last column has no room for its name.
    .filter((month) => month.week < weeks));
  const total = $derived(days.reduce((sum, day) => sum + day.reviews, 0));
  let hover = $state<(typeof cells)[number] | null>(null);
  const count = (reviews: number) => `${reviews} ${reviews === 1 ? "review" : "reviews"}`;
</script>

<section aria-label="Reviews">
  <header><h2>Reviews</h2><span>{hover ? `${dayLabel(hover.day)}: ${count(hover.reviews)}` : streak ? `${streak}-day streak` : ""}</span></header>
  <div class="calendar" style:--weeks={weeks} role="img" aria-label={`${count(total)} in 26 weeks, ${streak}-day streak`} onpointerleave={() => (hover = null)}>
    {#each months as month (month.week)}<span class="month" style:grid-column={month.week}>{month.label}</span>{/each}
    {#each cells as cell (cell.day)}
      <i class={`level${cell.level}`} style:grid-area={`${cell.weekday + 1} / ${cell.week}`} title={`${dayLabel(cell.day)}: ${count(cell.reviews)}`} role="presentation" onpointerenter={() => (hover = cell)}></i>
    {/each}
  </div>
</section>

<style>
  .calendar {
    display: grid;
    grid-template: 18px repeat(7, 20px) / repeat(var(--weeks), minmax(0, 1fr));
    gap: 4px;
  }
  .month {
    grid-row: 1;
    width: 0;
    color: var(--subtle);
    font-size: var(--fs-chrome);
    white-space: nowrap;
  }
  i {
    border: 1px solid var(--hairline);
    border-radius: min(3px, var(--r-panel));
  }
  i:hover {
    border-color: var(--ink);
  }
  .level1 {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .level2 {
    background: color-mix(in srgb, var(--accent) 62%, transparent);
  }
  .level3 {
    background: var(--accent);
  }
  @media (max-width: 600px) {
    .calendar {
      grid-template-rows: 18px repeat(7, 12px);
      gap: 2px;
    }
  }
</style>
