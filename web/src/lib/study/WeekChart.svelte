<script lang="ts">
  import { formatDay, hoursMinutes, shortDay, subjectOf } from "./planning";
  import { UNASSIGNED_COLOR, type StudyDay, type Workspace } from "./types";

  /** A week of study: one bar a day, stacked in the classes' colours. `large` names the days in full and writes each day's time. */
  let { data, days, large = false }: { data: Workspace; days: StudyDay[]; large?: boolean } = $props();
  /** A quiet week keeps short bars: the tallest stands for an hour at least. */
  const most = $derived(Math.max(3600, ...days.map((day) => day.seconds)));
  const minutes = (seconds: number) => hoursMinutes(Math.round(seconds / 60));
  const describe = (day: StudyDay) => {
    const parts = day.subjects.filter((part) => part.seconds >= 30);
    return `${shortDay(day.date)}: ${parts.length ? parts.map((part) => `${subjectOf(data, part.id)?.name ?? "No class"} ${minutes(part.seconds)}`).join(", ") : "none"}`;
  };
</script>

<div class="chart" class:large>
  {#each days as day (day.date)}
    <div class="day" class:today={day.date === data.stats.today} role="img" aria-label={describe(day)} title={describe(day)}>
      <div class="plot">
        {#if large && day.seconds >= 30}<span class="amount">{minutes(day.seconds)}</span>{/if}
        {#if day.seconds >= 30}
          <span class="bar" style:height={`${(day.seconds / most) * 100}%`}>{#each day.subjects as part (part.id)}<i style:flex-grow={part.seconds} style:background={subjectOf(data, part.id)?.color ?? UNASSIGNED_COLOR}></i>{/each}</span>
        {:else}<i class="none"></i>{/if}
      </div>
      <span>{formatDay(day.date, { weekday: large ? "short" : "narrow" })}</span>
    </div>
  {/each}
</div>

<style>
  .chart {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 10px;
    height: 120px;
  }
  .large {
    gap: 14px;
    height: 280px;
  }
  .day {
    display: grid;
    grid-template-rows: minmax(0, 1fr) 16px;
    gap: 8px;
    min-width: 0;
    color: var(--subtle);
    font-size: var(--fs-label);
    line-height: 16px;
    text-align: center;
  }
  .today {
    color: var(--ink);
  }
  .plot {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    min-height: 0;
  }
  .amount {
    flex: none;
    padding-bottom: 6px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .bar {
    display: flex;
    flex-direction: column;
    flex-shrink: 1;
    gap: 2px;
    min-height: 4px;
  }
  .bar i {
    flex: 1 1 0;
    min-height: 0;
    border-radius: min(4px, var(--r-panel));
  }
  .none {
    height: 3px;
    border-radius: min(2px, var(--r-panel));
    background: color-mix(in srgb, var(--ink) 12%, transparent);
  }
  @media (max-width: 760px) {
    .large {
      gap: 6px;
      height: 200px;
    }
    .large .amount {
      font-size: var(--fs-chrome);
    }
  }
</style>
