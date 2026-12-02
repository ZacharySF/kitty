<script lang="ts">
  import { midnight, weekDays } from "../../week";
  import type { WidgetLookProps } from "../types";
  import { calendarSpan, colorOf } from "./calendar.svelte";
  import LookFrame from "./LookFrame.svelte";

  /**
   * This week as tall tonal pills (the Widget looks module's "Day pills", after Material You):
   * a pill a day with its date and a point per event, today's on the tile's colour. A small
   * tile shows how many events today has and a bar a day, as tall as the day is full.
   */
  let { id, revision, onview }: WidgetLookProps = $props();
  const calendar = calendarSpan(() => ({ from: midnight(Date.now()), days: 7 }), () => revision);
  const days = $derived(weekDays(calendar.events ?? [], calendar.from || midnight(Date.now())));
  const day = (at: number, weekday: "long" | "short" | "narrow") => new Date(at).toLocaleDateString([], { weekday });
  const range = $derived(`${new Date(days[0].at).toLocaleDateString([], { month: "short", day: "numeric" })}–${new Date(days[6].at).toLocaleDateString([], { day: "numeric" })}`);
</script>

<LookFrame {id} title="This week" opens="calendar" onopen={() => onview?.("calendar")}>
  {#snippet tail()}<span class="range">{range}</span>{/snippet}
  {#if calendar.error}<p class="note" role="alert">{calendar.error}</p>
  {:else}
    <p class="count"><b>{days[0].events.length}</b><span>today</span></p>
    <ol class="pills">
      {#each days as item, index (item.at)}
        <li aria-current={index === 0 ? "date" : undefined} aria-label={`${day(item.at, "long")}: ${item.events.length} ${item.events.length === 1 ? "event" : "events"}`} style:--fill={Math.min(1, item.events.length / 4)}>
          <span class="dow"><span class="short">{day(item.at, "short")}</span><span class="letter">{day(item.at, "narrow")}</span></span>
          <strong>{new Date(item.at).getDate()}</strong>
          <span class="dots" aria-hidden="true">{#each item.events.slice(0, 3) as event (event.id)}<i style:background={colorOf(calendar.colors, event)}></i>{/each}</span>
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
  .count {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  .count b {
    font-family: var(--tile-number-font);
    font-weight: var(--tile-number-weight);
    font-size: clamp(40px, 24cqi, 56px);
    line-height: 1;
    letter-spacing: var(--tile-number-tracking);
  }
  .count span {
    color: var(--tile-muted);
    font-size: var(--fs-label);
    font-weight: 600;
  }
  .pills {
    flex: 1 1 auto;
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 5px;
    min-height: 92px;
    margin-top: 10px;
  }
  .pills li {
    display: grid;
    grid-template-rows: 1fr auto;
    justify-items: center;
    gap: 4px;
    color: var(--tile-muted);
    font-size: 11px;
    font-weight: 600;
  }
  /* Small: a bar a day, as tall as the day is full; the date and points come with room. */
  .pills li::before {
    content: "";
    grid-row: 1;
    align-self: end;
    width: 100%;
    height: calc(18% + var(--fill) * 82%);
    border-radius: 999px;
    background: var(--tile-well-hi);
  }
  .pills li[aria-current]::before {
    background: var(--tile-accent);
  }
  .pills li[aria-current] {
    color: var(--tile-ink);
  }
  .dow {
    grid-row: 2;
  }
  .short,
  strong,
  .dots {
    display: none;
  }
  .range {
    display: none;
  }
  @container (min-width: 360px) {
    .range {
      display: inline;
    }
    .count {
      display: none;
    }
    .pills {
      gap: 6px;
      margin-top: 0;
    }
    .pills li {
      grid-template-rows: auto;
      align-content: center;
      gap: 3px;
      padding: 12px 0;
      border-radius: 999px;
      background: var(--tile-well);
      font-size: var(--fs-label);
      font-weight: 500;
    }
    .pills li::before {
      display: none;
    }
    .dow {
      grid-row: auto;
    }
    .short {
      display: inline;
    }
    .letter {
      display: none;
    }
    strong {
      display: block;
      color: var(--tile-ink);
      font-family: var(--tile-number-font);
      font-size: clamp(18px, 5cqi, 26px);
      font-weight: var(--tile-number-weight);
      line-height: 1.1;
      font-variant-numeric: tabular-nums;
    }
    .dots {
      display: flex;
      gap: 3px;
      height: 6px;
    }
    .dots i {
      width: 6px;
      height: 6px;
      border-radius: 50%;
    }
    .pills li[aria-current] {
      background: var(--tile-accent);
      color: var(--tile-on-accent);
    }
    .pills li[aria-current] strong {
      color: inherit;
    }
    .pills li[aria-current] .dots i {
      background: var(--tile-on-accent) !important;
    }
  }
</style>
