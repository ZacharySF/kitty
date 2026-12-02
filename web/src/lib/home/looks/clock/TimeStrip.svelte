<script lang="ts">
  import { midnight, weekDays } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, colorOf, minuteClock } from "../week/calendar.svelte";
  import LookFrame from "../week/LookFrame.svelte";
  import { clockParts } from "../week/time";

  /**
   * The clock over the week (the Widget looks module's "Time and week", the clock half of the
   * merged clock-and-week widget): the time and date, then the seven days from today, a busy
   * day on a tonal disc and today on the tile's colour; a wide tile gives each day its date
   * and a point per event.
   */
  let { id, revision }: WidgetLookProps = $props();
  const clock = minuteClock();
  const today = $derived(midnight(clock.now));
  const calendar = calendarSpan(() => ({ from: today, days: 7 }), () => revision);
  const days = $derived(weekDays(calendar.events ?? [], today));
  const parts = $derived(clockParts(new Date(clock.now)));
</script>

<LookFrame {id} title="Clock" quiet>
  <div class="top">
    <p class="time"><time datetime={new Date(clock.now).toISOString()}>{parts.time}{#if parts.period}<small>{parts.period}</small>{/if}</time></p>
    <p class="date">{new Date(clock.now).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}</p>
  </div>
  <ol class="strip">
    {#each days as day, index (day.at)}
      <li aria-current={index === 0 ? "date" : undefined} class:busy={day.events.length > 0} aria-label={`${new Date(day.at).toLocaleDateString([], { weekday: "long" })}: ${day.events.length} ${day.events.length === 1 ? "event" : "events"}`}>
        <span class="dow"><span class="letter">{new Date(day.at).toLocaleDateString([], { weekday: "narrow" })}</span><span class="short">{new Date(day.at).toLocaleDateString([], { weekday: "short" })}</span></span>
        <strong>{new Date(day.at).getDate()}</strong>
        <span class="dots" aria-hidden="true">{#each day.events.slice(0, 3) as event (event.id)}<i style:background={colorOf(calendar.colors, event)}></i>{/each}</span>
      </li>
    {/each}
  </ol>
</LookFrame>

<style>
  .top {
    flex: 1 1 auto;
    display: grid;
    align-content: center;
    gap: 2px;
  }
  .time {
    font-family: var(--tile-number-font);
    font-size: clamp(40px, 26cqi, 60px);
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
    font-size: 0.3em;
    font-weight: 600;
    letter-spacing: 0;
  }
  .date {
    color: var(--tile-muted);
    font-size: 14px;
    font-weight: 500;
    white-space: nowrap;
  }
  /* Small: a disc a day with its initial. */
  .strip {
    display: flex;
    justify-content: space-between;
    gap: 2px;
    margin-top: 10px;
  }
  .strip li {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    color: var(--tile-muted);
    font-size: 11px;
    font-weight: 700;
  }
  .strip li.busy {
    background: var(--tile-well-hi);
    color: var(--tile-ink);
  }
  .strip li[aria-current] {
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
  .short,
  strong,
  .dots {
    display: none;
  }
  @container (min-width: 360px) {
    .top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
    }
    .time {
      font-size: clamp(48px, 12cqi, 72px);
    }
    .strip {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 4px;
    }
    .strip li {
      width: auto;
      height: auto;
      gap: 3px;
      padding: 7px 0 8px;
      border-radius: var(--tile-inner-radius);
      font-size: 11.5px;
      font-weight: 600;
    }
    .strip li.busy:not([aria-current]) {
      background: none;
      color: var(--tile-muted);
    }
    .letter {
      display: none;
    }
    .short {
      display: inline;
    }
    strong {
      display: block;
      color: var(--tile-ink);
      font-family: var(--tile-number-font);
      font-size: clamp(16px, 5cqi, 22px);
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
    .strip li[aria-current] strong {
      color: inherit;
    }
    .strip li[aria-current] .dots i {
      background: var(--tile-on-accent) !important;
    }
  }
</style>
