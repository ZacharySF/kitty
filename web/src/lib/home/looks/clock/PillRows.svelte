<script lang="ts">
  import { midnight, upcoming } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, minuteClock } from "../week/calendar.svelte";
  import LookFrame from "../week/LookFrame.svelte";
  import { clockParts, countdown } from "../week/time";

  /**
   * The clock as pill rows (the Widget looks module's "Pill rows"): the time, then a soft
   * capsule for today's next event with how long until it in a round answer at its end. A
   * wide tile puts the time in a capsule of its own, led by a small face.
   */
  let { id, revision }: WidgetLookProps = $props();
  const clock = minuteClock();
  const today = $derived(midnight(clock.now));
  const calendar = calendarSpan(() => ({ from: today, days: 1 }), () => revision);
  const parts = $derived(clockParts(new Date(clock.now)));
  const next = $derived(upcoming((calendar.events ?? []).filter((event) => !event.all_day), clock.now, 1).find((event) => midnight(event.at) === today));
  const date = $derived(new Date(clock.now).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }));
  const hour = $derived((new Date(clock.now).getHours() % 12) * 30 + new Date(clock.now).getMinutes() / 2);
  const minute = $derived(new Date(clock.now).getMinutes() * 6);
</script>

<LookFrame {id} title="Clock" quiet>
  <div class="rows">
    <div class="row hero">
      <svg class="face" viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="18" />
        <line x1="20" y1="20" x2="20" y2="11" transform={`rotate(${hour} 20 20)`} />
        <line class="min" x1="20" y1="20" x2="20" y2="6.5" transform={`rotate(${minute} 20 20)`} />
      </svg>
      <span class="mid">
        <span class="time"><time datetime={new Date(clock.now).toISOString()}>{parts.time}{#if parts.period}<small>{parts.period}</small>{/if}</time></span>
        <span class="date">{date}</span>
      </span>
    </div>
    <div class="row">
      {#if next}
        <span class="mid"><b>{next.title}</b></span>
        <span class="end"><time datetime={new Date(next.at).toISOString()}>{countdown(next.at - clock.now)}</time></span>
      {:else}
        <span class="mid"><b>{calendar.events ? "Nothing else today" : date}</b></span>
      {/if}
    </div>
  </div>
</LookFrame>

<style>
  .rows {
    flex: 1 1 auto;
    display: grid;
    grid-template-rows: 1fr minmax(46px, auto);
    gap: 6px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 0 7px 0 14px;
    border-radius: 999px;
    background: var(--tile-well);
  }
  /* Small: the time stands on the tile, no capsule. */
  .row.hero {
    padding: 0 4px;
    background: none;
  }
  .face,
  .date {
    display: none;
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
  .time {
    font-family: var(--tile-number-font);
    font-size: clamp(40px, 26cqi, 56px);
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
    font-size: 0.34em;
    font-weight: 600;
    letter-spacing: 0;
  }
  .date {
    overflow: hidden;
    color: var(--tile-muted);
    font-size: 12.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The round answer. */
  .end {
    display: grid;
    place-items: center;
    flex: none;
    min-width: 36px;
    height: 36px;
    padding: 0 8px;
    box-sizing: border-box;
    border-radius: 999px;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
    font-family: var(--tile-number-font);
    font-size: 13px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  @container (min-width: 360px) {
    .rows {
      grid-template-rows: 1.55fr 1fr;
    }
    .row.hero {
      gap: 14px;
      padding: 0 18px 0 10px;
      background: var(--tile-well);
    }
    .face {
      display: block;
      flex: none;
      width: 52px;
      height: 52px;
    }
    .date {
      display: block;
    }
    .time {
      font-size: clamp(36px, 9cqi, 52px);
    }
  }
  .face circle {
    fill: var(--tile-well-hi);
    stroke: var(--tile-accent);
    stroke-width: 2;
  }
  .face line {
    stroke: var(--tile-ink);
    stroke-width: 3.2;
    stroke-linecap: round;
  }
  .face .min {
    stroke: var(--tile-accent);
    stroke-width: 2.2;
  }
</style>
