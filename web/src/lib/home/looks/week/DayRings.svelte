<script lang="ts">
  import { midnight, weekDays } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, colorOf } from "./calendar.svelte";
  import LookFrame from "./LookFrame.svelte";
  import Ring from "./Ring.svelte";

  /**
   * This week as rings (the Widget looks module's "Rings" look): each of the seven days from
   * today a ring with a quarter per event in its calendar's colour. A small tile shows today's
   * ring large, holding how many events it has.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const calendar = calendarSpan(() => ({ from: midnight(Date.now()), days: 7 }), () => revision);
  const days = $derived(weekDays(calendar.events ?? [], calendar.from || midnight(Date.now())));
  const colors = (events: (typeof days)[number]["events"]) => events.map((event) => colorOf(calendar.colors, event));
  const count = (n: number) => `${n} ${n === 1 ? "event" : "events"}`;
</script>

<LookFrame {id} title="This week" opens="calendar" onopen={() => onview?.("calendar")}>
  {#if calendar.error}<p class="note" role="alert">{calendar.error}</p>
  {:else}
    <div class="today">
      <span class="big"><Ring colors={colors(days[0].events)} stroke={9}><b class="n">{days[0].events.length}</b><span class="u">today</span></Ring></span>
    </div>
    <ol class="rings">
      {#each days as day, index (day.at)}
        <li aria-current={index === 0 ? "date" : undefined} aria-label={`${new Date(day.at).toLocaleDateString([], { weekday: "long" })}: ${count(day.events.length)}`}>
          <span class="dow">{new Date(day.at).toLocaleDateString([], { weekday: "short" })}</span>
          <span class="small"><Ring colors={colors(day.events)} stroke={11}><strong>{new Date(day.at).getDate()}</strong></Ring></span>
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
  .today {
    flex: 1 1 auto;
    display: grid;
    place-items: center;
  }
  .big {
    width: clamp(112px, 64cqi, 168px);
  }
  .n {
    font-family: var(--tile-number-font);
    font-weight: var(--tile-number-weight);
    font-size: clamp(36px, 22cqi, 54px);
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
    font-variant-numeric: tabular-nums;
  }
  .u {
    color: var(--tile-muted);
    font-size: var(--fs-label);
    font-weight: 600;
  }
  .rings {
    display: none;
  }
  @container (min-width: 360px) {
    .today {
      display: none;
    }
    .rings {
      flex: 1 1 auto;
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      align-content: center;
      gap: 6px;
    }
  }
  .rings li {
    display: grid;
    justify-items: center;
    gap: 8px;
  }
  .dow {
    color: var(--tile-muted);
    font-size: var(--fs-label);
    font-weight: 600;
  }
  .small {
    width: min(100%, 60px);
  }
  strong {
    font-size: 15px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  /* Today: its date on a disc of the tile's colour. */
  li[aria-current] .dow {
    color: var(--tile-ink);
  }
  li[aria-current] strong {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--tile-accent);
    color: var(--tile-on-accent);
  }
</style>
