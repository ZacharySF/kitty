<script lang="ts">
  import { midnight, upcoming, weekDays } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, colorOf, minuteClock } from "./calendar.svelte";
  import LookFrame from "./LookFrame.svelte";
  import { countdown } from "./time";

  /**
   * This week as rows of coloured circles (the Widget looks module's "Coloured circles", after
   * iOS StandBy): on a small tile today and the next two days, each a circle with its date and
   * how many events it holds; on a wide one the next three events, today's with how long until.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const clock = minuteClock();
  const calendar = calendarSpan(() => ({ from: midnight(Date.now()), days: 7 }), () => revision);
  const start = $derived(calendar.from || midnight(Date.now()));
  const days = $derived(weekDays(calendar.events ?? [], start).slice(0, 3));
  const next = $derived(upcoming(calendar.events ?? [], clock.now, 3));
  /** "3:00 PM" today, "Thu 9:00 AM" later, "Thu" for an all-day event. */
  function when(event: { at: number; all_day: boolean }) {
    const day = new Date(event.at).toLocaleDateString([], { weekday: "short" });
    if (event.all_day) return day;
    const time = new Date(event.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return midnight(event.at) === midnight(clock.now) ? time : `${day} ${time}`;
  }
</script>

<LookFrame {id} title="This week" opens="calendar" onopen={() => onview?.("calendar")}>
  {#if calendar.error}<p class="note" role="alert">{calendar.error}</p>
  {:else}
    <ol class="rows days">
      {#each days as day, index (day.at)}
        <li aria-current={index === 0 ? "date" : undefined}>
          <span class="disc" style:--dot={day.events[0] ? colorOf(calendar.colors, day.events[0]) : null}>{new Date(day.at).getDate()}</span>
          <span class="label"><b>{index === 0 ? "Today" : new Date(day.at).toLocaleDateString([], { weekday: "long" })}</b><span>{day.events.length ? `${day.events.length} ${day.events.length === 1 ? "event" : "events"}` : "Free"}</span></span>
        </li>
      {/each}
    </ol>
    {#if calendar.events}
      {#if next.length}
        <ul class="rows events">
          {#each next as event (event.id)}
            <li>
              <span class="disc" style:--dot={colorOf(calendar.colors, event)}>{new Date(event.at).getDate()}</span>
              <span class="label"><b>{event.title}</b><time datetime={new Date(event.at).toISOString()}>{when(event)}</time></span>
              {#if !event.all_day && midnight(event.at) === midnight(clock.now)}<span class="left">{countdown(event.at - clock.now)}</span>{/if}
            </li>
          {/each}
        </ul>
      {:else}<p class="note events">Nothing scheduled.</p>{/if}
    {/if}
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
    align-content: space-around;
    gap: 8px;
  }
  .rows li {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  /* A circle of the day's (or event's) calendar colour, its date on it in the tile's ink: a
     solid calendar colour would not hold dark text in every theme. */
  .disc {
    display: grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--dot, transparent) 34%, var(--tile-well-hi));
    box-shadow: inset 0 0 0 2.5px var(--dot, transparent);
    color: var(--tile-ink);
    font-family: var(--tile-number-font);
    font-size: 16px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .label {
    display: grid;
    min-width: 0;
  }
  .label b {
    overflow: hidden;
    font-size: 15px;
    font-weight: 600;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .label span,
  .label time {
    color: var(--tile-muted);
    font-size: 13px;
    font-weight: 600;
  }
  li[aria-current] .label b {
    color: var(--tile-accent-ink);
  }
  .left {
    margin-left: auto;
    flex: none;
    font-family: var(--tile-number-font);
    font-size: 20px;
    font-weight: var(--tile-number-weight);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .events {
    display: none;
  }
  @container (min-width: 360px) {
    .days {
      display: none;
    }
    .events {
      display: grid;
    }
    p.events {
      display: block;
    }
  }
</style>
