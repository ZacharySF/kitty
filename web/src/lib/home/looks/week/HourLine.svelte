<script lang="ts">
  import { midnight, upcoming, weekDays } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, colorOf, minuteClock } from "./calendar.svelte";
  import LookFrame from "./LookFrame.svelte";
  import { countdown } from "./time";

  /**
   * This week as one strip with today on an hour line (the Widget looks module's "Week and hour
   * line", the week half of the merged clock-and-week widget): seven days with a point per
   * event, today's on the tile's colour, and what comes next. A wide tile adds today's timed
   * events as spans on a line of the day's hours, with a mark at now.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const clock = minuteClock();
  const calendar = calendarSpan(() => ({ from: midnight(Date.now()), days: 7 }), () => revision);
  const start = $derived(calendar.from || midnight(Date.now()));
  const days = $derived(weekDays(calendar.events ?? [], start));
  const next = $derived(upcoming(calendar.events ?? [], clock.now, 1)[0]);
  const hours = (at: number) => (at - start) / 3_600_000;
  const spans = $derived(
    days[0].events.filter((event) => !event.all_day).map((event) => ({ event, from: Math.max(0, hours(Date.parse(event.start))), to: Math.min(24, hours(Date.parse(event.end))) })),
  );
  // The line runs 8 AM to 10 PM, longer when now or today's events do.
  const first = $derived(Math.max(0, Math.min(8, Math.floor(hours(clock.now)), ...spans.map((span) => Math.floor(span.from)))));
  const last = $derived(Math.min(24, Math.max(22, Math.ceil(hours(clock.now)), ...spans.map((span) => Math.ceil(span.to)))));
  const place = (hour: number) => `${((hour - first) / (last - first)) * 100}%`;
  const ticks = $derived(Array.from({ length: Math.floor((last - first) / 4) + 1 }, (_, index) => first + index * 4));
  const label = (hour: number) => new Date(start + hour * 3_600_000).toLocaleTimeString([], { hour: "numeric" });
</script>

<LookFrame {id} title="This week" opens="calendar" onopen={() => onview?.("calendar")}>
  {#if calendar.error}<p class="note" role="alert">{calendar.error}</p>
  {:else}
    <ol class="strip">
      {#each days as day, index (day.at)}
        <li aria-current={index === 0 ? "date" : undefined} aria-label={`${new Date(day.at).toLocaleDateString([], { weekday: "long" })}: ${day.events.length} ${day.events.length === 1 ? "event" : "events"}`}>
          <span class="dow"><span class="short">{new Date(day.at).toLocaleDateString([], { weekday: "short" })}</span><span class="letter">{new Date(day.at).toLocaleDateString([], { weekday: "narrow" })}</span></span>
          <strong>{new Date(day.at).getDate()}</strong>
          <span class="dots" aria-hidden="true">{#each day.events.slice(0, 3) as event (event.id)}<i style:background={colorOf(calendar.colors, event)}></i>{/each}</span>
        </li>
      {/each}
    </ol>
    <div class="day" aria-hidden="true">
      <div class="line">
        {#each spans as span (span.event.id)}
          <i class="span" style:left={place(span.from)} style:width={`calc(${((span.to - span.from) / (last - first)) * 100}% - 3px)`} style:background={colorOf(calendar.colors, span.event)}></i>
        {/each}
        {#if hours(clock.now) >= first && hours(clock.now) <= last}<i class="now" style:left={place(hours(clock.now))}></i>{/if}
      </div>
      <div class="ticks">{#each ticks as hour (hour)}<span style:left={place(hour)}>{label(hour)}</span>{/each}</div>
    </div>
    {#if next}
      <p class="next" style:--calendar-color={colorOf(calendar.colors, next)}><i aria-hidden="true"></i><span class="title">{next.title}</span><time datetime={new Date(next.at).toISOString()}>in {countdown(next.at - clock.now)}</time></p>
    {:else if calendar.events}<p class="next none">Nothing scheduled.</p>{/if}
  {/if}
</LookFrame>

<style>
  .note {
    color: var(--tile-muted);
    font-size: var(--fs-label);
  }
  .strip {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 4px;
  }
  .strip li {
    display: grid;
    justify-items: center;
    gap: 3px;
    padding: 7px 0 8px;
    border-radius: var(--tile-inner-radius);
    color: var(--tile-muted);
  }
  .dow {
    font-size: 11.5px;
    font-weight: 600;
  }
  .short {
    display: none;
  }
  strong {
    color: var(--tile-ink);
    font-family: var(--tile-number-font);
    font-size: clamp(16px, 6cqi, 22px);
    font-weight: var(--tile-number-weight);
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .dots {
    display: flex;
    gap: 3px;
    height: 5px;
  }
  .dots i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
  }
  .strip li[aria-current] {
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .strip li[aria-current] strong {
    color: inherit;
  }
  .strip li[aria-current] .dots i {
    background: var(--tile-on-accent) !important;
  }
  .day {
    display: none;
  }
  .next {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: auto;
    padding: 10px 4px 0;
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
  .next time,
  .none {
    margin-left: auto;
    flex: none;
    color: var(--tile-muted);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .none {
    margin-left: 0;
  }
  @container (min-width: 360px) {
    .short {
      display: inline;
    }
    .letter {
      display: none;
    }
    .day {
      display: grid;
      gap: 6px;
      margin-top: auto;
      padding-top: 12px;
    }
    .next {
      margin-top: 0;
      padding-top: 8px;
    }
  }
  .line {
    position: relative;
    height: 22px;
    border-radius: 999px;
    background: var(--tile-well);
  }
  .span {
    position: absolute;
    top: 4px;
    bottom: 4px;
    min-width: 6px;
    border-radius: 999px;
  }
  .now {
    position: absolute;
    top: -4px;
    bottom: -4px;
    width: 3px;
    margin-left: -1.5px;
    border-radius: 999px;
    background: var(--tile-ink);
  }
  .ticks {
    position: relative;
    height: 13px;
    color: var(--tile-muted);
    font-size: 10.5px;
    font-weight: 600;
  }
  .ticks span {
    position: absolute;
    transform: translateX(-50%);
    white-space: nowrap;
  }
  .ticks span:first-child {
    transform: none;
  }
  .ticks span:last-child:not(:first-child) {
    transform: translateX(-100%);
  }
</style>
