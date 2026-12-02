<script lang="ts">
  import { midnight, upcoming } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, colorOf, minuteClock } from "./calendar.svelte";
  import LookFrame from "./LookFrame.svelte";
  import { monthSpan, monthWeeks } from "./time";

  /**
   * Today's date large beside the month (the Widget looks module's "Big date", after iOS's
   * calendar tile): the date in the tile's colour, what comes next, and on a wide tile the
   * month with this week banded, a point under each day with something on it.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const clock = minuteClock();
  const today = $derived(midnight(clock.now));
  // The month, and a week past it, so what comes next on its last days is there too.
  const calendar = calendarSpan(() => { const span = monthSpan(today); return { from: span.from, days: span.days + 7 }; }, () => revision);
  const weeks = $derived(monthWeeks(today));
  // Every event with when it starts (an all-day one at its day's midnight), soonest first.
  const dated = $derived(upcoming(calendar.events ?? [], 0, Infinity));
  const busy = $derived(new Set(dated.map((event) => midnight(event.at))));
  const next = $derived(dated.find((event) => event.at > clock.now));
  const later = $derived(dated.filter((event) => event.at > clock.now && midnight(event.at) === today).length);
  const date = (options: Intl.DateTimeFormatOptions) => new Date(today).toLocaleDateString([], options);
  const LETTERS = Array.from({ length: 7 }, (_, index) => new Date(2026, 10, 30 + index).toLocaleDateString([], { weekday: "narrow" }));
</script>

<LookFrame {id} title="This week" opens="calendar" onopen={() => onview?.("calendar")}>
  {#if calendar.error}<p class="note" role="alert">{calendar.error}</p>
  {:else}
    <div class="layout">
      <div class="head">
        <p class="big">
          <b class="date">{new Date(today).getDate()}</b>
          <span class="month"><b>{date({ month: "short" })}</b><span>{date({ weekday: "short" })}</span></span>
        </p>
        {#if next}
          <p class="next" style:--calendar-color={colorOf(calendar.colors, next)}><i aria-hidden="true"></i><span class="title">{next.title}</span></p>
          <p class="sub">{next.all_day ? new Date(next.at).toLocaleDateString([], { weekday: "short" }) : new Date(next.at).toLocaleTimeString([], { ...(midnight(next.at) === today ? {} : { weekday: "short" }), hour: "numeric", minute: "2-digit" })}</p>
          {#if later > 1}<p class="sub">{later - 1} more today</p>{/if}
        {:else if calendar.events}<p class="sub">Nothing scheduled.</p>{/if}
      </div>
      <table class="grid" aria-label={date({ month: "long", year: "numeric" })}>
        <thead><tr>{#each LETTERS as letter, index (index)}<th scope="col">{letter}</th>{/each}</tr></thead>
        <tbody>
          {#each weeks as row, index (index)}
            <tr class:week={row.includes(today)}>
              {#each row as at, column (column)}
                <td class:busy={at !== null && busy.has(at)} aria-current={at === today ? "date" : undefined}>{at === null ? "" : new Date(at).getDate()}</td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</LookFrame>

<style>
  .note,
  .sub {
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .layout {
    flex: 1 1 auto;
    display: grid;
    align-content: center;
  }
  .big {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 8px;
  }
  .date {
    color: var(--tile-accent-ink);
    font-family: var(--tile-number-font);
    font-size: clamp(60px, 34cqi, 92px);
    font-weight: var(--tile-number-weight);
    line-height: 0.9;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .month {
    display: grid;
    padding-left: 12px;
    border-left: 1px solid var(--hairline);
    font-size: 18px;
    font-weight: 600;
    line-height: 1.25;
  }
  .month span {
    color: var(--tile-muted);
    font-size: 14px;
    font-weight: 500;
  }
  .next {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 13.5px;
    font-weight: 600;
  }
  .next i {
    flex: none;
    width: 4px;
    height: 14px;
    border-radius: 999px;
    background: var(--calendar-color);
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sub {
    padding-left: 10px;
  }
  .grid {
    display: none;
  }
  @container (min-width: 360px) {
    .layout {
      grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
      align-items: center;
      gap: 18px;
    }
    .grid {
      display: table;
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      text-align: center;
    }
  }
  th {
    padding-bottom: 2px;
    color: var(--tile-muted);
    font-size: 11px;
    font-weight: 600;
  }
  td {
    position: relative;
    height: 21px;
    color: var(--tile-ink);
  }
  tr.week td {
    background: var(--tile-well);
  }
  tr.week td:first-child {
    border-radius: 999px 0 0 999px;
  }
  tr.week td:last-child {
    border-radius: 0 999px 999px 0;
  }
  td.busy::after {
    content: "";
    position: absolute;
    left: 50%;
    bottom: 1px;
    width: 3px;
    height: 3px;
    margin-left: -1.5px;
    border-radius: 50%;
    background: var(--tile-muted);
  }
  td[aria-current] {
    color: var(--tile-accent-ink);
    font-weight: 800;
  }
  td[aria-current]::before {
    content: "";
    position: absolute;
    inset: 0;
    margin: auto;
    width: 1.9em;
    height: 1.9em;
    border: 1.5px solid var(--tile-accent);
    border-radius: 50%;
  }
</style>
