<script lang="ts">
  import { midnight, upcoming } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, colorOf, minuteClock } from "../week/calendar.svelte";
  import LookFrame from "../week/LookFrame.svelte";
  import { clockParts, countdown, nearness } from "../week/time";

  /**
   * The clock counting down in bars (the Widget looks module's "Countdown bars", after iOS's
   * battery meters): the time, then a bar for each of today's next events with how long until
   * it starts, filled as near as it is over the next twelve hours. One bar on a small tile,
   * three beside the time on a wide one.
   */
  let { id, revision }: WidgetLookProps = $props();
  const clock = minuteClock();
  const today = $derived(midnight(clock.now));
  const calendar = calendarSpan(() => ({ from: today, days: 1 }), () => revision);
  const parts = $derived(clockParts(new Date(clock.now)));
  const next = $derived(upcoming((calendar.events ?? []).filter((event) => !event.all_day), clock.now, 3).filter((event) => midnight(event.at) === today));
</script>

<LookFrame {id} title="Clock" quiet>
  <div class="layout">
    <div class="when">
      <p class="time"><time datetime={new Date(clock.now).toISOString()}>{parts.time}{#if parts.period}<small>{parts.period}</small>{/if}</time></p>
      <p class="sub">{new Date(clock.now).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}</p>
    </div>
    {#if next.length}
      <ul class="bars">
        {#each next as event (event.id)}
          <li style:--calendar-color={colorOf(calendar.colors, event)}>
            <span class="name">{event.title}</span>
            <b>{countdown(event.at - clock.now)}</b>
            <span class="track" aria-hidden="true"><i style:transform={`scaleX(${nearness(event.at, clock.now)})`}></i></span>
          </li>
        {/each}
      </ul>
    {:else if calendar.events}<p class="sub none">Nothing else today.</p>{/if}
  </div>
</LookFrame>

<style>
  .layout {
    flex: 1 1 auto;
    display: grid;
    align-content: space-between;
    gap: 12px;
  }
  .when {
    display: grid;
    gap: 4px;
  }
  .time {
    font-family: var(--tile-number-font);
    font-size: clamp(38px, 22cqi, 52px);
    font-weight: var(--tile-number-weight);
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  small {
    margin-left: 0.2em;
    color: var(--tile-muted);
    font-family: var(--font-ui);
    font-size: 0.32em;
    font-weight: 600;
    letter-spacing: 0;
  }
  .sub {
    color: var(--tile-muted);
    font-size: 14px;
    font-weight: 500;
  }
  .bars {
    display: grid;
    gap: 14px;
  }
  /* Small: only the soonest. */
  .bars li:not(:first-child) {
    display: none;
  }
  .bars li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 6px 8px;
  }
  .name {
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 13px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bars b {
    font-family: var(--tile-number-font);
    font-size: 18px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .track {
    grid-column: 1 / -1;
    height: 12px;
    border-radius: 999px;
    background: var(--tile-well);
    overflow: hidden;
  }
  .track i {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--calendar-color);
    transform-origin: left;
  }
  @container (min-width: 360px) {
    .layout {
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      gap: 24px;
    }
    .time {
      font-size: clamp(44px, 11cqi, 64px);
    }
    .bars li:not(:first-child) {
      display: grid;
    }
    .bars b {
      font-size: 20px;
    }
    .track {
      height: 14px;
    }
  }
</style>
