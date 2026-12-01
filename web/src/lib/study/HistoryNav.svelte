<script lang="ts">
  import DatePicker from "../ui/DatePicker.svelte";
  import Select from "../ui/Select.svelte";
  import { addDays, hoursMinutes } from "./planning";
  import type { Stats } from "./types";

  /** The history list's bar: step or jump through weeks and months, the period's total, and Log study. */
  let { stats, period, date, onnavigate, onlog }: {
    stats: Stats;
    period: "week" | "month";
    date: string;
    onnavigate: (anchor: string, period?: "week" | "month") => void;
    /** Opens a new record; the + button shows when given. */
    onlog?: () => void;
  } = $props();
  const id = $props.id();
  const PERIODS = [{ value: "week", label: "Week" }, { value: "month", label: "Month" }];

  const noon = (day: string) => new Date(`${day}T12:00:00Z`);
  /** "Nov 23 – 29" or "November 2026"; another year's week names its year. */
  const range = $derived.by(() => {
    const { start, end } = stats.history;
    if (period === "month") return noon(start).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
    const year = start.slice(0, 4) === stats.today.slice(0, 4) ? {} : { year: "numeric" as const };
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC", ...year }).formatRange(noon(start), noon(addDays(end, -1)));
  });
  // Records cannot lie in the future, so the period holding today is the last one.
  const last = $derived(stats.history.end > stats.today);
  const unit = $derived(period === "week" ? "Week" : "Month");
</script>

<header class="bar">
  <button type="button" class="pill icon" aria-label={`Previous ${period}`} onclick={() => onnavigate(stats.history.previous)}>
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>
  </button>
  <div class="jump"><DatePicker id="{id}-jump" label={unit} display={range} look="button" action="today" value={date || stats.today} onpick={(day) => onnavigate(day)} /></div>
  <button type="button" class="pill icon" aria-label={`Next ${period}`} disabled={last} onclick={() => onnavigate(stats.history.next)}>
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
  </button>
  <div class="period">
    <Select label="Period" options={PERIODS} value={period} onchange={(next) => onnavigate(stats.history.start, next as "week" | "month")} />
  </div>
  <span class="total" title={`${stats.history.session_count} records, ${stats.timezone}`}>{hoursMinutes(Math.round(stats.history.seconds / 60))}</span>
  {#if onlog}
    <button type="button" class="pill icon primary" aria-label="Log study" aria-keyshortcuts="l" title="Log study (L)" onclick={onlog}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
    </button>
  {/if}
</header>

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--hairline);
  }
  .bar > :global(*) {
    flex: none;
  }
  .bar > .jump {
    display: grid;
    flex: 0 1 auto;
    min-width: 0;
  }
  .icon {
    justify-content: center;
    width: var(--control-h);
    padding: 0;
  }
  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .period {
    margin-left: 4px;
  }
  .total {
    margin-left: auto;
    margin-right: 4px;
    font: 500 var(--fs-subheading) / 1 var(--font-code);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  /* A narrow list puts the total and Log study on a second line. */
  @container records (max-width: 430px) {
    .bar {
      flex-wrap: wrap;
    }
  }
</style>
