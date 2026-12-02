<script lang="ts">
  import { midnight } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, colorOf, minuteClock } from "../week/calendar.svelte";
  import LookFrame from "../week/LookFrame.svelte";
  import { clockParts, dialArcs } from "../week/time";
  import Dial from "./Dial.svelte";

  /**
   * The clock as a face that carries what comes next (the Widget looks module's "Classes on
   * the dial"): the next twelve hours' events are arcs on its rim in their calendars' colours.
   * A wider tile adds the time in figures and the events the arcs stand for.
   */
  let { id, revision }: WidgetLookProps = $props();
  const clock = minuteClock();
  const today = $derived(midnight(clock.now));
  // Twelve hours from late in the day run into tomorrow.
  const calendar = calendarSpan(() => ({ from: today, days: 2 }), () => revision);
  const arcs = $derived(dialArcs(calendar.events ?? [], clock.now));
  const parts = $derived(clockParts(new Date(clock.now)));
  const at = (time: number) => new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
</script>

<LookFrame {id} title="Clock" quiet>
  <div class="layout">
    <div class="face"><Dial now={clock.now} arcs={arcs.map((item) => ({ a0: item.a0, a1: item.a1, color: colorOf(calendar.colors, item.event) }))} /></div>
    <div class="side">
      <p class="time"><time datetime={new Date(clock.now).toISOString()}>{parts.time}{#if parts.period}<small>{parts.period}</small>{/if}</time></p>
      <p class="date">{new Date(clock.now).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}</p>
      {#if arcs.length}
        <ul class="legend">
          {#each arcs.slice(0, 3) as item (item.event.id)}
            <li style:--calendar-color={colorOf(calendar.colors, item.event)}><i aria-hidden="true"></i><span class="title">{item.event.title}</span><time datetime={new Date(item.from).toISOString()}>{item.from === clock.now ? "Now" : at(item.from)}</time></li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>
</LookFrame>

<style>
  .layout {
    flex: 1 1 auto;
    display: grid;
    place-items: center;
  }
  .face {
    width: clamp(120px, 84cqi, 200px);
  }
  /* A small tile is all face; the figures stay for assistive technology. */
  .side {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  @container (min-width: 360px) {
    .layout {
      grid-template-columns: auto minmax(0, 1fr);
      gap: clamp(16px, 5cqi, 28px);
      justify-items: start;
    }
    .face {
      width: clamp(140px, 40cqi, 200px);
    }
    .side {
      position: static;
      height: auto;
      overflow: visible;
      clip-path: none;
      display: grid;
      gap: 4px;
      min-width: 0;
      width: 100%;
      white-space: normal;
    }
  }
  .time {
    font-family: var(--tile-number-font);
    font-weight: var(--tile-number-weight);
    font-size: clamp(36px, 10cqi, 56px);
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
  .date {
    color: var(--tile-muted);
    font-size: var(--fs-label);
    font-weight: 500;
  }
  .legend {
    display: grid;
    gap: 6px;
    margin-top: 10px;
  }
  .legend li {
    display: grid;
    grid-template-columns: 10px minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 600;
  }
  .legend i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--calendar-color);
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .legend time {
    color: var(--tile-muted);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
</style>
