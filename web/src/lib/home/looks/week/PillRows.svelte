<script lang="ts">
  import { midnight, weekDays } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan } from "./calendar.svelte";
  import LookFrame from "./LookFrame.svelte";

  /**
   * This week as pill rows (the Widget looks module's "Pill rows"): today and the next two days,
   * each a soft capsule with its date, its name and, in a round answer at its end, how many
   * events it holds. A wide tile adds each day's first event.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const calendar = calendarSpan(() => ({ from: midnight(Date.now()), days: 7 }), () => revision);
  const days = $derived(weekDays(calendar.events ?? [], calendar.from || midnight(Date.now())).slice(0, 3));
  function first(event: { title: string; start: string; all_day: boolean }) {
    return event.all_day ? event.title : `${event.title}, ${new Date(event.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  }
</script>

<LookFrame {id} title="This week" opens="calendar" onopen={() => onview?.("calendar")}>
  {#if calendar.error}<p class="note" role="alert">{calendar.error}</p>
  {:else}
    <ol class="rows">
      {#each days as day, index (day.at)}
        <li aria-current={index === 0 ? "date" : undefined}>
          <b class="lead">{new Date(day.at).getDate()}</b>
          <span class="mid">
            <b>{index === 0 ? "Today" : new Date(day.at).toLocaleDateString([], { weekday: "long" })}</b>
            <span class="first">{day.events[0] ? first(day.events[0]) : "Free"}</span>
          </span>
          <span class="end" class:empty={!day.events.length} aria-label={`${day.events.length} ${day.events.length === 1 ? "event" : "events"}`}>{day.events.length}</span>
        </li>
      {/each}
    </ol>
  {/if}
</LookFrame>

<style>
  .note {
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .rows {
    flex: 1 1 auto;
    display: grid;
    grid-auto-rows: minmax(40px, 1fr);
    gap: 6px;
  }
  .rows li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 0 6px 0 14px;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .rows li[aria-current] {
    background: var(--tile-well-hi);
  }
  .lead {
    flex: none;
    min-width: 24px;
    font-family: var(--tile-number-font);
    font-size: 20px;
    font-weight: var(--tile-number-weight);
    font-variant-numeric: tabular-nums;
  }
  .mid {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .mid b {
    overflow: hidden;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .first {
    display: none;
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 12.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  @container (min-width: 360px) {
    .first {
      display: block;
    }
  }
  /* The round answer: the day's count on the tile's colour, an outline when it is free. */
  .end {
    display: grid;
    place-items: center;
    flex: none;
    min-width: 32px;
    height: 32px;
    padding: 0 6px;
    box-sizing: border-box;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
    font-family: var(--tile-number-font);
    font-size: 13px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .end.empty {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px var(--tile-accent);
    color: var(--tile-accent-ink);
  }
</style>
