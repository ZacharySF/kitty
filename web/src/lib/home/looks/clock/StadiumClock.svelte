<script lang="ts">
  import { midnight, upcoming } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, minuteClock } from "../week/calendar.svelte";
  import LookFrame from "../week/LookFrame.svelte";
  import { clockParts, countdown } from "../week/time";

  /**
   * The clock in tonal stadiums (the Widget looks module's "Stadium clock", after Material
   * You): the hours over the minutes under a date chip; a wide tile sets the time in a stadium
   * beside a countdown pill for each of today's next two events, like Material's timers.
   */
  let { id, revision }: WidgetLookProps = $props();
  const clock = minuteClock();
  const today = $derived(midnight(clock.now));
  const calendar = calendarSpan(() => ({ from: today, days: 1 }), () => revision);
  const parts = $derived(clockParts(new Date(clock.now)));
  const next = $derived(upcoming((calendar.events ?? []).filter((event) => !event.all_day), clock.now, 2).filter((event) => midnight(event.at) === today));
  const date = (options: Intl.DateTimeFormatOptions) => new Date(clock.now).toLocaleDateString([], options);
</script>

<LookFrame {id} title="Clock" quiet>
  <div class="layout" class:timed={next.length > 0}>
    <div class="face">
      <span class="chip">{date({ weekday: "short", day: "numeric" })}</span>
      <span class="date">{date({ weekday: "long", month: "short", day: "numeric" })}</span>
      <p class="time">
        <time datetime={new Date(clock.now).toISOString()}><span class="hours">{parts.hours}</span><span class="colon">:</span><span class="minutes">{parts.minutes}</span>{#if parts.period}<small>{parts.period}</small>{/if}</time>
      </p>
    </div>
    {#if next.length}
      <ul class="timers">
        {#each next as event, index (event.id)}
          <li class:on={index === 0}><b>{countdown(event.at - clock.now)}</b><span>{event.title}</span></li>
        {/each}
      </ul>
    {/if}
  </div>
</LookFrame>

<style>
  .layout {
    flex: 1 1 auto;
    display: grid;
  }
  .face {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 8px;
    min-width: 0;
  }
  .chip {
    padding: 4px 12px;
    border-radius: 999px;
    background: var(--tile-well-hi);
    font-size: var(--fs-label);
    font-weight: 600;
  }
  .date {
    display: none;
    color: var(--tile-muted);
    font-size: 15px;
    font-weight: 500;
  }
  .time {
    font-family: var(--tile-number-font);
    font-weight: var(--tile-number-weight);
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  /* Small: the hours over the minutes, the minutes in the tile's colour. */
  .time time {
    display: grid;
    justify-items: center;
    font-size: clamp(52px, 34cqi, 78px);
    line-height: 0.92;
  }
  .minutes {
    color: var(--tile-accent-ink);
  }
  .colon,
  small {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .timers {
    display: none;
  }
  @container (min-width: 360px) {
    .layout.timed {
      grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
      gap: 10px;
    }
    .face {
      gap: 2px;
      border-radius: 999px;
      background: var(--tile-well);
    }
    .chip {
      display: none;
    }
    .date {
      display: block;
    }
    .time time {
      display: block;
      color: var(--tile-ink);
      font-size: clamp(44px, 14cqi, 84px);
      line-height: 1;
    }
    .minutes {
      color: inherit;
    }
    .colon,
    small {
      position: static;
      width: auto;
      height: auto;
      overflow: visible;
      clip-path: none;
    }
    small {
      margin-left: 0.18em;
      color: var(--tile-muted);
      font-family: var(--font-ui);
      font-size: 0.26em;
      font-weight: 600;
      letter-spacing: 0;
    }
    .timers {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      gap: 10px;
    }
  }
  .timers li {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 4px;
    min-width: 0;
    padding: 12px 10px;
    border-radius: 999px;
    background: var(--tile-well);
    text-align: center;
  }
  .timers b {
    font-family: var(--tile-number-font);
    font-size: clamp(17px, 4.4cqi, 30px);
    font-weight: var(--tile-number-weight);
    line-height: 1.05;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .timers span {
    display: -webkit-box;
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1.25;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .timers li.on {
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .timers li.on span {
    color: inherit;
  }
</style>
