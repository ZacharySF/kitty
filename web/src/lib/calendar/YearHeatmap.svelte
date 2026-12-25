<script lang="ts">
  import { dateAt } from "./dates";
  import { duration } from "./plan";
  import { viewDays } from "./views";

  /** Twelve months of day numbers, each deeper the more hours are booked on it. A day opens that day, a month's name that month. */
  let { year, busy, today, onday, onmonth }: {
    year: string;
    /** Booked minutes per `YYYY-MM-DD`. */
    busy: Record<string, number>;
    today: string;
    onday: (day: string) => void;
    onmonth: (day: string) => void;
  } = $props();
  const level = (minutes: number) => (minutes < 20 ? 0 : minutes < 120 ? 1 : minutes < 210 ? 2 : minutes < 300 ? 3 : 4);
  const name = new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" });
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: "narrow", timeZone: "UTC" });
  const months = $derived(Array.from({ length: 12 }, (_, i) => {
    const first = `${year}-${String(i + 1).padStart(2, "0")}-01`;
    return { first, name: name.format(dateAt(first)), days: viewDays("month", first) };
  }));
  const booked = (day: string) => (busy[day] ? `${duration(busy[day])} booked` : "Free");
</script>

<section class="year" aria-label="Year overview">
  {#each months as month (month.first)}
    <div role="group" aria-label={`${month.name} ${year}`}>
      <h3><button type="button" onclick={() => onmonth(month.first)}>{month.name}</button></h3>
      <div class="days">
        {#each month.days.slice(0, 7) as day (day)}<span aria-hidden="true">{weekday.format(dateAt(day))}</span>{/each}
        {#each month.days as day (day)}
          {#if day.slice(0, 7) === month.first.slice(0, 7)}
            <button type="button" data-level={level(busy[day] ?? 0)} class:today={day === today} aria-current={day === today ? "date" : undefined}
              title={booked(day)} aria-label={`${day}: ${booked(day)}`} onclick={() => onday(day)}>{Number(day.slice(8))}</button>
          {:else}<i></i>{/if}
        {/each}
      </div>
    </div>
  {/each}
</section>

<style>
  .year {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 226px), 1fr));
    gap: 26px 40px;
    max-width: 1360px;
    margin-inline: auto;
    padding: 20px var(--page-x) 28px;
  }
  h3 {
    margin: 0 0 4px;
  }
  h3 button {
    min-height: var(--control-h);
    padding: 0;
    background: none;
    font: inherit;
  }
  h3 button:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 2px;
    font-size: var(--fs-label);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  span {
    height: 22px;
    color: var(--subtle);
  }
  .days button {
    height: 28px;
    padding: 0;
    border-radius: min(5px, var(--r-panel));
    background: color-mix(in srgb, var(--accent) var(--heat, 0%), transparent);
    color: var(--ink);
  }
  .days button:hover {
    box-shadow: inset 0 0 0 1px var(--muted);
  }
  [data-level="1"] {
    --heat: 9%;
  }
  [data-level="2"] {
    --heat: 16%;
  }
  [data-level="3"] {
    --heat: 23%;
  }
  [data-level="4"] {
    --heat: 30%;
  }
  @media (max-width: 760px) {
    .year {
      padding-inline: 14px;
    }
  }
  .days .today {
    box-shadow: inset 0 0 0 1.5px var(--accent);
    font-weight: 700;
  }
</style>
